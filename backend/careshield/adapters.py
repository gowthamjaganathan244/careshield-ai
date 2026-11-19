"""AWS service adapters with explicit unavailable states.

``synthetic`` mode never pretends to call AWS:
* storage uses a clearly labelled in-memory *local intake* (not S3);
* Macie raises ``SetupRequired`` so the UI shows a setup-required state
  instead of fabricated classification results.
"""

from __future__ import annotations

import threading
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from typing import Any, Literal, Protocol

from .config import Settings
from .errors import ApiError


class SetupRequired(ApiError):
    def __init__(self, service: str) -> None:
        super().__init__(
            503,
            "setup_required",
            f"{service} is not connected in this environment (synthetic mode). Deploy the AWS stack to enable it.",
        )


# --------------------------------------------------------------------------- storage


@dataclass(frozen=True)
class UploadTarget:
    method: Literal["POST", "PUT"]
    url: str
    fields: dict[str, str]
    expires_at: datetime
    mode: Literal["s3_presigned_post", "local_intake"]


@dataclass(frozen=True)
class ObjectInfo:
    size_bytes: int
    content_type: str | None
    sse_algorithm: str | None
    kms_key_id: str | None
    version_id: str | None


class Storage(Protocol):
    bucket: str
    live: bool

    def upload_target(self, key: str, content_type: str, max_bytes: int, upload_id: str) -> UploadTarget: ...
    def head(self, key: str) -> ObjectInfo | None: ...
    def read_head(self, key: str, n: int) -> bytes: ...
    def read_all(self, key: str, limit: int) -> bytes: ...
    def posture(self, bucket: str) -> list[PostureCheck]: ...


class S3Storage:
    live = True

    def __init__(self, settings: Settings, client: Any | None = None) -> None:
        import boto3

        assert settings.intake_bucket
        self.bucket = settings.intake_bucket
        self.kms_key_arn = settings.kms_key_arn
        from botocore.config import Config

        # SigV4 is required for presigned POST policies (boto3 otherwise defaults to legacy SigV2 fields).
        self.s3 = client or boto3.client(
            "s3",
            region_name=settings.region,
            endpoint_url=f"https://s3.{settings.region}.amazonaws.com",
            config=Config(signature_version="s3v4", retries={"mode": "standard", "max_attempts": 3}),
        )

    def upload_target(self, key: str, content_type: str, max_bytes: int, upload_id: str) -> UploadTarget:
        expires = 300
        fields: dict[str, str] = {"Content-Type": content_type, "x-amz-server-side-encryption": "aws:kms"}
        conditions: list[Any] = [
            {"bucket": self.bucket},
            ["eq", "$key", key],
            ["eq", "$Content-Type", content_type],
            ["content-length-range", 1, max_bytes],
            {"x-amz-server-side-encryption": "aws:kms"},
        ]
        if self.kms_key_arn:
            fields["x-amz-server-side-encryption-aws-kms-key-id"] = self.kms_key_arn
            conditions.append({"x-amz-server-side-encryption-aws-kms-key-id": self.kms_key_arn})
        post = self.s3.generate_presigned_post(
            Bucket=self.bucket, Key=key, Fields=fields, Conditions=conditions, ExpiresIn=expires
        )
        return UploadTarget(
            method="POST",
            url=post["url"],
            fields={k: str(v) for k, v in post["fields"].items()},
            expires_at=datetime.now(UTC) + timedelta(seconds=expires),
            mode="s3_presigned_post",
        )

    def head(self, key: str) -> ObjectInfo | None:
        from botocore.exceptions import ClientError

        try:
            r = self.s3.head_object(Bucket=self.bucket, Key=key)
        except ClientError as exc:
            if exc.response.get("Error", {}).get("Code") in ("404", "NoSuchKey", "NotFound"):
                return None
            raise
        return ObjectInfo(
            size_bytes=int(r["ContentLength"]),
            content_type=r.get("ContentType"),
            sse_algorithm=r.get("ServerSideEncryption"),
            kms_key_id=r.get("SSEKMSKeyId"),
            version_id=r.get("VersionId"),
        )

    def read_head(self, key: str, n: int) -> bytes:
        body: bytes = self.s3.get_object(Bucket=self.bucket, Key=key, Range=f"bytes=0-{n - 1}")["Body"].read()
        return body

    def read_all(self, key: str, limit: int) -> bytes:
        body: bytes = self.s3.get_object(Bucket=self.bucket, Key=key, Range=f"bytes=0-{limit - 1}")["Body"].read()
        return body

    def posture(self, bucket: str) -> list[PostureCheck]:
        return s3_posture(self.s3, bucket)


@dataclass(frozen=True)
class PostureCheck:
    key: str
    label: str
    status: Literal["passed", "failed", "not_evaluated", "error"]
    detail: str


def s3_posture(s3: Any, bucket: str) -> list[PostureCheck]:
    """Read-only bucket checks. Anything that cannot be read is reported as not evaluated — never passed."""
    from botocore.exceptions import ClientError

    checks: list[PostureCheck] = []

    def run(key: str, label: str, fn: Any) -> None:
        try:
            status, detail = fn()
            checks.append(PostureCheck(key, label, status, detail))
        except ClientError as exc:
            code = exc.response.get("Error", {}).get("Code", "Error")
            if code in ("AccessDenied", "AccessDeniedException"):
                checks.append(PostureCheck(key, label, "not_evaluated", "Insufficient permission to read"))
            elif code in ("NoSuchPublicAccessBlockConfiguration", "ServerSideEncryptionConfigurationNotFoundError"):
                checks.append(PostureCheck(key, label, "failed", f"Not configured ({code})"))
            else:
                checks.append(PostureCheck(key, label, "error", code))

    def pab() -> tuple[str, str]:
        c = s3.get_public_access_block(Bucket=bucket)["PublicAccessBlockConfiguration"]
        ok = all(
            c.get(k) for k in ("BlockPublicAcls", "IgnorePublicAcls", "BlockPublicPolicy", "RestrictPublicBuckets")
        )
        return ("passed" if ok else "failed"), ", ".join(f"{k}={v}" for k, v in c.items())

    def enc() -> tuple[str, str]:
        rules = s3.get_bucket_encryption(Bucket=bucket)["ServerSideEncryptionConfiguration"]["Rules"]
        d = rules[0]["ApplyServerSideEncryptionByDefault"]
        ok = d.get("SSEAlgorithm") == "aws:kms"
        return ("passed" if ok else "failed"), f"{d.get('SSEAlgorithm')} key={d.get('KMSMasterKeyID', 'default')}"

    def versioning() -> tuple[str, str]:
        v = s3.get_bucket_versioning(Bucket=bucket).get("Status", "Disabled")
        return ("passed" if v == "Enabled" else "failed"), f"Versioning {v}"

    def policy_status() -> tuple[str, str]:
        public = s3.get_bucket_policy_status(Bucket=bucket)["PolicyStatus"]["IsPublic"]
        return (
            "failed" if public else "passed"
        ), "Bucket policy is public" if public else "Bucket policy is not public"

    run("s3_public_access_block", "S3 Block Public Access (bucket)", pab)
    run("s3_default_encryption", "Default encryption is SSE-KMS", enc)
    run("s3_versioning", "Object versioning", versioning)
    run("s3_policy_not_public", "Bucket policy not public", policy_status)
    return checks


@dataclass
class LocalIntake:
    """In-memory store for synthetic mode. Labelled as *not* S3 everywhere it surfaces."""

    bucket: str = "local-intake (not S3)"
    live: bool = False
    api_base: str = ""
    objects: dict[str, tuple[bytes, str]] = field(default_factory=dict)
    _lock: threading.Lock = field(default_factory=threading.Lock)

    def upload_target(self, key: str, content_type: str, max_bytes: int, upload_id: str) -> UploadTarget:
        return UploadTarget(
            method="PUT",
            url=f"{self.api_base}/api/local-intake/{upload_id}",
            fields={},
            expires_at=datetime.now(UTC) + timedelta(minutes=5),
            mode="local_intake",
        )

    def put(self, key: str, body: bytes, content_type: str) -> None:
        with self._lock:
            self.objects[key] = (body, content_type)

    def head(self, key: str) -> ObjectInfo | None:
        with self._lock:
            item = self.objects.get(key)
        if item is None:
            return None
        return ObjectInfo(
            size_bytes=len(item[0]), content_type=item[1], sse_algorithm=None, kms_key_id=None, version_id=None
        )

    def read_head(self, key: str, n: int) -> bytes:
        return self.objects[key][0][:n]

    def read_all(self, key: str, limit: int) -> bytes:
        return self.objects[key][0][:limit]

    def posture(self, bucket: str) -> list[PostureCheck]:
        return []


# --------------------------------------------------------------------------- macie


@dataclass(frozen=True)
class MacieJobStatus:
    provider_job_id: str
    status: str  # RUNNING | PAUSED | CANCELLED | COMPLETE | IDLE | USER_PAUSED
    objects_scanned: int | None
    objects_skipped_unsupported: int | None
    last_run_error: str | None


class Macie(Protocol):
    live: bool

    def create_job(
        self, name: str, bucket: str, prefixes: list[str], custom_identifier_ids: list[str], client_token: str
    ) -> str: ...
    def describe_job(self, provider_job_id: str) -> MacieJobStatus: ...
    def findings_for_job(self, provider_job_id: str) -> list[dict[str, Any]]: ...
    def test_custom_identifier(self, regex: str, keywords: list[str], max_distance: int, sample: str) -> int: ...


class MacieClient:
    live = True

    def __init__(self, settings: Settings, account_id: str, client: Any | None = None) -> None:
        import boto3

        self.account_id = account_id
        self.macie = client or boto3.client("macie2", region_name=settings.region)

    def create_job(
        self, name: str, bucket: str, prefixes: list[str], custom_identifier_ids: list[str], client_token: str
    ) -> str:
        resp = self.macie.create_classification_job(
            jobType="ONE_TIME",
            name=name[:500],
            clientToken=client_token,
            samplingPercentage=100,
            managedDataIdentifierSelector="RECOMMENDED",
            customDataIdentifierIds=custom_identifier_ids,
            s3JobDefinition={
                "bucketDefinitions": [{"accountId": self.account_id, "buckets": [bucket]}],
                "scoping": {
                    "includes": {
                        "and": [
                            {
                                "simpleScopeTerm": {
                                    "comparator": "STARTS_WITH",
                                    "key": "OBJECT_KEY",
                                    "values": prefixes[:50],
                                }
                            }
                        ]
                    }
                },
            },
            tags={"project": "careshield-ai", "data": "synthetic"},
        )
        return str(resp["jobId"])

    def describe_job(self, provider_job_id: str) -> MacieJobStatus:
        r = self.macie.describe_classification_job(jobId=provider_job_id)
        stats = r.get("statistics", {})
        return MacieJobStatus(
            provider_job_id=provider_job_id,
            status=str(r.get("jobStatus", "IDLE")),
            objects_scanned=None
            if stats.get("approximateNumberOfObjectsToProcess") is None
            else int(stats.get("approximateNumberOfObjectsToProcess", 0)),
            objects_skipped_unsupported=None,
            last_run_error=(r.get("lastRunErrorStatus") or {}).get("code"),
        )

    def findings_for_job(self, provider_job_id: str) -> list[dict[str, Any]]:
        ids: list[str] = []
        token: str | None = None
        while True:
            kwargs: dict[str, Any] = {
                "findingCriteria": {"criterion": {"classificationDetails.jobId": {"eq": [provider_job_id]}}},
                "maxResults": 50,
            }
            if token:
                kwargs["nextToken"] = token
            page = self.macie.list_findings(**kwargs)
            ids.extend(page.get("findingIds", []))
            token = page.get("nextToken")
            if not token:
                break
        out: list[dict[str, Any]] = []
        for i in range(0, len(ids), 50):
            out.extend(self.macie.get_findings(findingIds=ids[i : i + 50]).get("findings", []))
        return out

    def test_custom_identifier(self, regex: str, keywords: list[str], max_distance: int, sample: str) -> int:
        r = self.macie.test_custom_data_identifier(
            regex=regex, keywords=keywords, maximumMatchDistance=max_distance, sampleText=sample
        )
        return int(r.get("matchCount", 0))


class UnavailableMacie:
    live = False

    def create_job(self, *args: Any, **kwargs: Any) -> str:
        raise SetupRequired("Amazon Macie")

    def describe_job(self, provider_job_id: str) -> MacieJobStatus:
        raise SetupRequired("Amazon Macie")

    def findings_for_job(self, provider_job_id: str) -> list[dict[str, Any]]:
        raise SetupRequired("Amazon Macie")

    def test_custom_identifier(self, regex: str, keywords: list[str], max_distance: int, sample: str) -> int:
        raise SetupRequired("Amazon Macie")


# --------------------------------------------------------------------------- guardduty & cloudtrail

SAMPLE_FINDING_TYPES = [
    "Policy:S3/BucketBlockPublicAccessDisabled",
    "Discovery:S3/AnomalousBehavior",
    "UnauthorizedAccess:IAMUser/InstanceCredentialExfiltration.OutsideAWS",
]


class GuardDuty(Protocol):
    live: bool

    def create_sample_findings(self, finding_types: list[str]) -> str: ...


class GuardDutyClient:
    live = True

    def __init__(self, settings: Settings, client: Any | None = None) -> None:
        import boto3

        self.gd = client or boto3.client("guardduty", region_name=settings.region)

    def create_sample_findings(self, finding_types: list[str]) -> str:
        detectors = self.gd.list_detectors().get("DetectorIds", [])
        if not detectors:
            raise ApiError(409, "guardduty_disabled", "GuardDuty has no detector in this Region")
        self.gd.create_sample_findings(DetectorId=detectors[0], FindingTypes=finding_types)
        return str(detectors[0])


class UnavailableGuardDuty:
    live = False

    def create_sample_findings(self, finding_types: list[str]) -> str:
        raise SetupRequired("Amazon GuardDuty")


class CloudTrail(Protocol):
    live: bool

    def data_event_checks(self, bucket: str) -> list[PostureCheck]: ...


class CloudTrailClient:
    live = True

    def __init__(self, settings: Settings, client: Any | None = None) -> None:
        import boto3

        self.ct = client or boto3.client("cloudtrail", region_name=settings.region)

    def data_event_checks(self, bucket: str) -> list[PostureCheck]:
        trails = self.ct.describe_trails(includeShadowTrails=False).get("trailList", [])
        if not trails:
            return [PostureCheck("cloudtrail_trail", "CloudTrail trail exists", "failed", "No trail in this Region")]
        covered = False
        names: list[str] = []
        for t in trails:
            sel = self.ct.get_event_selectors(TrailName=t["TrailARN"])
            names.append(str(t.get("Name")))
            blob = str(sel.get("AdvancedEventSelectors") or sel.get("EventSelectors") or "")
            if "AWS::S3::Object" in blob and (bucket in blob or "arn:aws:s3" in blob):
                covered = True
        return [
            PostureCheck("cloudtrail_trail", "CloudTrail trail exists", "passed", ", ".join(names)),
            PostureCheck(
                "cloudtrail_s3_data_events",
                "S3 object-level data events for intake bucket",
                "passed" if covered else "failed",
                "Data event selector covers S3 objects" if covered else "No S3 object data-event selector found",
            ),
        ]


class UnavailableCloudTrail:
    live = False

    def data_event_checks(self, bucket: str) -> list[PostureCheck]:
        return []


# --------------------------------------------------------------------------- wiring


@dataclass
class Adapters:
    storage: Storage
    macie: Macie
    guardduty: GuardDuty = field(default_factory=UnavailableGuardDuty)
    cloudtrail: CloudTrail = field(default_factory=UnavailableCloudTrail)


def build_adapters(settings: Settings) -> Adapters:
    if settings.data_mode == "synthetic":
        return Adapters(storage=LocalIntake(), macie=UnavailableMacie())
    import boto3

    account = boto3.client("sts", region_name=settings.region).get_caller_identity()["Account"]
    return Adapters(
        storage=S3Storage(settings),
        macie=MacieClient(settings, account),
        guardduty=GuardDutyClient(settings),
        cloudtrail=CloudTrailClient(settings),
    )
