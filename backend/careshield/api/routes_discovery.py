"""Privacy Discovery: secure upload, Macie classification jobs, findings, custom identifiers."""

from __future__ import annotations

import hashlib
import re
import uuid
from datetime import UTC, datetime
from typing import Annotated, Literal

from fastapi import APIRouter, Query, Request
from pydantic import BaseModel, Field

from ..adapters import Adapters, LocalIntake
from ..errors import ApiError
from ..ingest.macie import InvalidFinding, normalise_macie_finding
from ..ingest.service import ingest_finding
from ..models import (
    AuditEvent,
    ClassificationJob,
    ClassificationStatus,
    CustomIdentifier,
    EncryptionInfo,
    EventSource,
    FindingProvider,
    JobStatus,
    Provenance,
    SecurityEvent,
    SecurityFinding,
    Severity,
    Specimen,
)
from ..validation import ALLOWED, PendingUpload, validate_content, validate_declared
from .context import Ctx, Cursor, Limit, Page, paginate

router = APIRouter(prefix="/api")


def adapters(request: Request) -> Adapters:
    a: Adapters = request.app.state.adapters
    return a


def _now() -> datetime:
    return datetime.now(UTC)


def _event(
    ctx: Ctx,
    etype: str,
    summary: str,
    resource: str,
    source: EventSource = EventSource.APPLICATION,
    case_id: str | None = None,
) -> None:
    eid = f"evt-{uuid.uuid4().hex[:12]}"
    now = _now()
    ctx.store.events[eid] = SecurityEvent(
        id=eid,
        org_id=ctx.principal.org_id,
        case_id=case_id,
        correlation_id=ctx.correlation_id,
        type=etype,
        source=source,
        occurred_at=now,
        ingested_at=now,
        summary=summary,
        actor=ctx.principal.id,
        resource=resource,
        provenance=Provenance.APPLICATION,
    )


def _audit(
    ctx: Ctx, action: str, resource: str, result: Literal["success", "denied", "failure"], case_id: str | None = None
) -> None:
    ctx.store.append_audit(
        AuditEvent(
            id=f"aud-{uuid.uuid4().hex[:12]}",
            org_id=ctx.principal.org_id,
            timestamp=_now(),
            actor=ctx.principal.id,
            resource=resource,
            action=action,
            result=result,
            source=EventSource.APPLICATION,
            case_id=case_id,
            correlation_id=ctx.correlation_id,
        )
    )


# --------------------------------------------------------------------------- upload


class UploadRequest(BaseModel):
    filename: str = Field(min_length=1, max_length=128)
    content_type: str = Field(min_length=1, max_length=128)
    size_bytes: int = Field(gt=0)


class UploadAuthorisation(BaseModel):
    upload_id: str
    specimen_id: str
    method: Literal["POST", "PUT"]
    url: str
    fields: dict[str, str]
    expires_at: datetime
    mode: Literal["s3_presigned_post", "local_intake"]
    max_bytes: int


class AcceptedFormats(BaseModel):
    extensions: list[str]
    max_bytes: int
    note: str


@router.get("/upload-policy", response_model=AcceptedFormats)
def accepted_formats(ctx: Ctx) -> AcceptedFormats:
    ctx.require_org_action("document:list")
    return AcceptedFormats(
        extensions=sorted(ALLOWED),
        max_bytes=ctx.settings.max_upload_bytes,
        note="Formats Amazon Macie can classify. Images are not accepted: Macie does not perform OCR.",
    )


@router.post("/documents/upload-requests", response_model=UploadAuthorisation, status_code=201)
def request_upload(ctx: Ctx, body: UploadRequest, request: Request) -> UploadAuthorisation:
    ctx.require_org_action("document:upload")
    declared = validate_declared(body.filename, body.content_type, body.size_bytes, ctx.settings.max_upload_bytes)
    a = adapters(request)
    upload_id = f"upl-{uuid.uuid4().hex}"
    specimen_id = f"spc-{uuid.uuid4().hex[:12]}"
    # Server-chosen key: the caller cannot pick the destination prefix.
    key = f"intake/{ctx.principal.org_id}/{specimen_id}/{declared.filename.replace(' ', '_')}"
    if isinstance(a.storage, LocalIntake):
        a.storage.api_base = str(request.base_url).rstrip("/")
    target = a.storage.upload_target(key, declared.content_type, declared.size_bytes, upload_id)
    with ctx.store.lock:
        ctx.store.pending_uploads[upload_id] = PendingUpload(
            upload_id=upload_id,
            specimen_id=specimen_id,
            org_id=ctx.principal.org_id,
            user_id=ctx.principal.id,
            key=key,
            declared=declared,
            expires_at=target.expires_at,
        )
    _audit(ctx, "document:upload_authorised", specimen_id, "success")
    return UploadAuthorisation(
        upload_id=upload_id,
        specimen_id=specimen_id,
        method=target.method,
        url=target.url,
        fields=target.fields,
        expires_at=target.expires_at,
        mode=target.mode,
        max_bytes=declared.size_bytes,
    )


@router.put("/local-intake/{upload_id}", status_code=204)
async def local_intake_put(ctx: Ctx, upload_id: str, request: Request) -> None:
    """Synthetic-mode stand-in for the S3 presigned POST. Never available in AWS mode."""
    a = adapters(request)
    if not isinstance(a.storage, LocalIntake):
        raise ApiError(404, "not_found", "Resource not found")
    pending = _pending(ctx, upload_id)
    declared = pending.declared
    body = await request.body()
    if len(body) != declared.size_bytes:
        raise ApiError(422, "size_mismatch", "Uploaded size does not match the authorised size")
    if request.headers.get("content-type", "").split(";")[0] != declared.content_type:
        raise ApiError(422, "content_type_mismatch", "Uploaded content type does not match the authorisation")
    a.storage.put(pending.key, body, declared.content_type)


def _pending(ctx: Ctx, upload_id: str) -> PendingUpload:
    pending = ctx.store.pending_uploads.get(upload_id)
    if pending is None or pending.org_id != ctx.principal.org_id or pending.user_id != ctx.principal.id:
        raise ApiError(404, "not_found", "Upload authorisation not found")
    if pending.expires_at < _now():
        raise ApiError(410, "upload_expired", "Upload authorisation has expired")
    return pending


class ConfirmUpload(BaseModel):
    upload_id: str = Field(pattern=r"^upl-[0-9a-f]{32}$")


@router.post("/documents/confirm", response_model=Specimen, status_code=201)
def confirm_upload(ctx: Ctx, body: ConfirmUpload, request: Request) -> Specimen:
    ctx.require_org_action("document:upload")
    pending = _pending(ctx, body.upload_id)
    declared = pending.declared
    key = pending.key
    a = adapters(request)
    info = a.storage.head(key)
    if info is None:
        raise ApiError(409, "upload_incomplete", "The file has not been received yet")
    if info.size_bytes != declared.size_bytes:
        _audit(ctx, "document:upload_rejected", pending.specimen_id, "failure")
        raise ApiError(422, "size_mismatch", "Stored object size does not match the authorised size")
    if a.storage.live and info.sse_algorithm != "aws:kms":
        _audit(ctx, "document:upload_rejected", pending.specimen_id, "failure")
        raise ApiError(422, "encryption_missing", "Stored object is not encrypted with SSE-KMS")
    small_text = declared.extension in (".csv", ".txt", ".json", ".docx") and declared.size_bytes <= 2 * 1024 * 1024
    full = a.storage.read_all(key, declared.size_bytes) if small_text else None
    try:
        validate_content(declared, a.storage.read_head(key, 1024), full)
    except ApiError:
        _audit(ctx, "document:upload_rejected", pending.specimen_id, "failure")
        raise
    digest = hashlib.sha256(full).hexdigest() if full is not None else "computed-by-s3-checksum"
    provenance = Provenance.LIVE_AWS if a.storage.live else Provenance.APPLICATION
    spec = Specimen(
        id=pending.specimen_id,
        org_id=ctx.principal.org_id,
        filename=declared.filename,
        content_type=declared.content_type,
        size_bytes=declared.size_bytes,
        pages=1,
        sha256=digest,
        bucket=a.storage.bucket,
        object_key=key,
        kind="referral_letter" if "referral" in declared.filename.lower() else "other",
        uploaded_by=ctx.principal.id,
        uploaded_at=_now(),
        classification_status=ClassificationStatus.NOT_SCANNED,
        encryption=EncryptionInfo(
            algorithm="aws:kms" if info.sse_algorithm == "aws:kms" else "unknown",
            kms_key_ref=info.kms_key_id,
            bucket_key_enabled=None,
            verified=a.storage.live,
            provenance=provenance,
        ),
        owner_id=ctx.principal.id,
        provenance=provenance,
    )
    with ctx.store.lock:
        ctx.store.specimens[spec.id] = spec
        ctx.store.pending_uploads.pop(body.upload_id, None)
    _event(
        ctx,
        "document.uploaded",
        f"{spec.filename} uploaded to {'private S3 intake' if a.storage.live else 'local intake (not S3)'}",
        spec.id,
    )
    _audit(ctx, "document:upload", spec.id, "success")
    return spec


# --------------------------------------------------------------------------- classification jobs


class CreateJob(BaseModel):
    specimen_ids: list[Annotated[str, Field(pattern=r"^spc-[a-z0-9-]{3,40}$")]] = Field(min_length=1, max_length=20)


_MACIE_STATUS = {
    "RUNNING": JobStatus.RUNNING,
    "IDLE": JobStatus.PENDING,
    "PAUSED": JobStatus.RUNNING,
    "USER_PAUSED": JobStatus.RUNNING,
    "COMPLETE": JobStatus.COMPLETE,
    "CANCELLED": JobStatus.CANCELLED,
}


@router.post("/classification-jobs", response_model=ClassificationJob, status_code=201)
def create_job(ctx: Ctx, body: CreateJob, request: Request) -> ClassificationJob:
    ctx.require_org_action("classification:request")
    specs: list[Specimen] = []
    for sid in dict.fromkeys(body.specimen_ids):
        spec = ctx.store.specimens.get(sid)
        if spec is None or spec.org_id != ctx.principal.org_id:
            raise ApiError(404, "not_found", "Resource not found")
        if spec.content_type.startswith("image/"):
            raise ApiError(422, "unsupported_type", f"{spec.filename} is an image; Macie cannot classify images")
        specs.append(spec)
    a = adapters(request)
    prefixes = [s.object_key.rsplit("/", 1)[0] + "/" for s in specs]
    job_id = f"job-{uuid.uuid4().hex[:8]}"
    custom_ids = [
        c.provider_identifier_id
        for c in ctx.store.custom_identifiers.values()
        if c.org_id == ctx.principal.org_id and c.provider_identifier_id
    ]
    try:
        provider_job_id = a.macie.create_job(
            name=f"careshield-{job_id}",
            bucket=specs[0].bucket,
            prefixes=prefixes,
            custom_identifier_ids=custom_ids,
            client_token=job_id,
        )
    except ApiError:
        _audit(ctx, "classification:request", ",".join(s.id for s in specs), "failure")
        raise
    job = ClassificationJob(
        id=job_id,
        org_id=ctx.principal.org_id,
        provider_job_id=provider_job_id,
        name=f"Targeted: {', '.join(s.filename for s in specs)}"[:200],
        status=JobStatus.PENDING,
        specimen_ids=[s.id for s in specs],
        custom_identifier_ids=[c.id for c in ctx.store.custom_identifiers.values() if c.provider_identifier_id],
        created_by=ctx.principal.id,
        created_at=_now(),
        provenance=Provenance.LIVE_AWS,
    )
    with ctx.store.lock:
        ctx.store.jobs[job.id] = job
        for s in specs:
            s.classification_status = ClassificationStatus.PENDING
    _event(ctx, "classification.requested", f"Macie job {provider_job_id} requested", job.id)
    return job


@router.get("/classification-jobs", response_model=Page[ClassificationJob])
def list_jobs(ctx: Ctx, limit: Limit = 50, cursor: Cursor = None) -> Page[ClassificationJob]:
    ctx.require_org_action("classification:read")
    items = sorted(
        (j for j in ctx.store.jobs.values() if j.org_id == ctx.principal.org_id),
        key=lambda j: j.created_at,
        reverse=True,
    )
    return paginate(items, limit, cursor)


class JobRefresh(BaseModel):
    job: ClassificationJob
    findings_created: int
    findings_duplicate: int
    invalid_findings: int


@router.post("/classification-jobs/{job_id}/refresh", response_model=JobRefresh)
def refresh_job(ctx: Ctx, job_id: str, request: Request) -> JobRefresh:
    """Poll Macie for real status; import findings only once the job reports COMPLETE."""
    ctx.require_org_action("classification:read")
    job = ctx.store.jobs.get(job_id)
    if job is None or job.org_id != ctx.principal.org_id:
        raise ApiError(404, "not_found", "Resource not found")
    if job.provenance != Provenance.LIVE_AWS or not job.provider_job_id:
        raise ApiError(409, "not_refreshable", "This job is a synthetic fixture and has no provider job to refresh")
    a = adapters(request)
    status = a.macie.describe_job(job.provider_job_id)
    job.status = _MACIE_STATUS.get(status.status, JobStatus.PENDING)
    job.status_reason = status.last_run_error
    created = dup = invalid = 0
    if job.status == JobStatus.COMPLETE:
        job.completed_at = job.completed_at or _now()
        for raw in a.macie.findings_for_job(job.provider_job_id):
            try:
                finding = normalise_macie_finding(raw, ctx.principal.org_id, Provenance.LIVE_AWS)
            except InvalidFinding:
                invalid += 1
                continue
            res = ingest_finding(ctx.store, finding)
            created += res.outcome == "created"
            dup += res.outcome != "created"
        found = {f.specimen_id for f in ctx.store.findings.values() if f.job_id == job.id}
        for sid in job.specimen_ids:
            spec = ctx.store.specimens.get(sid)
            if (
                spec
                and sid not in found
                and spec.classification_status in (ClassificationStatus.PENDING, ClassificationStatus.RUNNING)
            ):
                spec.classification_status = ClassificationStatus.NO_FINDINGS
    elif job.status == JobStatus.RUNNING:
        for sid in job.specimen_ids:
            if (spec := ctx.store.specimens.get(sid)) and spec.classification_status == ClassificationStatus.PENDING:
                spec.classification_status = ClassificationStatus.RUNNING
    return JobRefresh(job=job, findings_created=created, findings_duplicate=dup, invalid_findings=invalid)


# --------------------------------------------------------------------------- findings


@router.get("/findings", response_model=Page[SecurityFinding])
def list_findings(
    ctx: Ctx,
    limit: Limit = 50,
    cursor: Cursor = None,
    provider: FindingProvider | None = None,
    severity: Severity | None = None,
    specimen_id: Annotated[str | None, Query(max_length=64)] = None,
    detection_type: Annotated[str | None, Query(max_length=64)] = None,
) -> Page[SecurityFinding]:
    ctx.require_org_action("finding:read")
    items = [
        f
        for f in ctx.store.findings.values()
        if f.org_id == ctx.principal.org_id
        and (provider is None or f.provider == provider)
        and (severity is None or f.provider_severity == severity)
        and (specimen_id is None or f.specimen_id == specimen_id)
        and (detection_type is None or any(d.type == detection_type for d in f.detections))
    ]
    items.sort(key=lambda f: f.last_observed_at, reverse=True)
    return paginate(items, limit, cursor)


@router.get("/findings/{finding_id}", response_model=SecurityFinding)
def get_finding(ctx: Ctx, finding_id: str) -> SecurityFinding:
    f = ctx.store.findings.get(finding_id)
    if f is None:
        raise ApiError(404, "not_found", "Resource not found")
    ctx.require("finding:read", f.id, f.org_id, case_id=f.investigation_id)
    return f


# --------------------------------------------------------------------------- custom identifiers


@router.get("/custom-identifiers", response_model=list[CustomIdentifier])
def list_custom_identifiers(ctx: Ctx) -> list[CustomIdentifier]:
    ctx.require_org_action("classification:read")
    return [c for c in ctx.store.custom_identifiers.values() if c.org_id == ctx.principal.org_id]


class IdentifierTest(BaseModel):
    sample_text: str = Field(min_length=1, max_length=1000)


class IdentifierTestResult(BaseModel):
    identifier_id: str
    engine: Literal["amazon_macie", "local_regex_preview"]
    match_count: int
    keyword_present: bool
    matches_masked: list[str]
    note: str


def _mask(value: str) -> str:
    return value[:6] + "•" * max(0, len(value) - 8) + value[-2:] if len(value) > 8 else "•" * len(value)


@router.post("/custom-identifiers/{identifier_id}/test", response_model=IdentifierTestResult)
def test_custom_identifier(
    ctx: Ctx, identifier_id: str, body: IdentifierTest, request: Request
) -> IdentifierTestResult:
    ctx.require_org_action("classification:read")
    cid = ctx.store.custom_identifiers.get(identifier_id)
    if cid is None or cid.org_id != ctx.principal.org_id:
        raise ApiError(404, "not_found", "Resource not found")
    a = adapters(request)
    text = body.sample_text
    lowered = text.lower()
    keyword_present = any(k.lower() in lowered for k in cid.keywords)
    matches = [m.group(0) for m in re.finditer(cid.regex, text)]
    if a.macie.live:
        count = a.macie.test_custom_identifier(cid.regex, cid.keywords, cid.maximum_match_distance, text)
        return IdentifierTestResult(
            identifier_id=cid.id,
            engine="amazon_macie",
            match_count=count,
            keyword_present=keyword_present,
            matches_masked=[_mask(m) for m in matches][:10],
            note="Match count from Macie TestCustomDataIdentifier.",
        )
    # Local preview approximates Macie: regex match AND a keyword within the sample.
    count = len(matches) if keyword_present else 0
    return IdentifierTestResult(
        identifier_id=cid.id,
        engine="local_regex_preview",
        match_count=count,
        keyword_present=keyword_present,
        matches_masked=[_mask(m) for m in matches][:10],
        note="Local preview only — not Amazon Macie. Proximity (maximum match distance) is not evaluated locally.",
    )
