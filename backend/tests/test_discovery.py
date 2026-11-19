from __future__ import annotations

import base64
import io
import json
import zipfile
from collections.abc import Callable
from typing import Any

import pytest
from fastapi.testclient import TestClient

from careshield.adapters import Adapters, LocalIntake, MacieJobStatus, S3Storage
from careshield.api.app import create_app
from careshield.ingest.macie import InvalidFinding, normalise_macie_finding
from careshield.ingest.service import ingest_finding
from careshield.models import Provenance
from careshield.store import InMemoryStore
from tests.conftest import make_settings

H = Callable[[str], dict[str, str]]
PDF = b"%PDF-1.7\n% SYNTHETIC DOCUMENT - NOT A REAL PATIENT\n" + b"x" * 200


def upload(client: TestClient, headers: dict[str, str], name: str, ctype: str, body: bytes) -> Any:
    auth = client.post(
        "/api/documents/upload-requests",
        headers=headers,
        json={"filename": name, "content_type": ctype, "size_bytes": len(body)},
    )
    assert auth.status_code == 201, auth.text
    a = auth.json()
    assert a["mode"] == "local_intake" and a["method"] == "PUT"
    put = client.put(
        a["url"].replace("http://testserver", ""), content=body, headers={**headers, "Content-Type": ctype}
    )
    assert put.status_code == 204, put.text
    return client.post("/api/documents/confirm", headers=headers, json={"upload_id": a["upload_id"]})


# --------------------------------------------------------------------------- upload


def test_full_local_upload_flow(client: TestClient, as_user: H, store: InMemoryStore) -> None:
    res = upload(client, as_user("u-gp"), "Referral_Synthetic.pdf", "application/pdf", PDF)
    assert res.status_code == 201
    spec = res.json()
    assert spec["classification_status"] == "not_scanned"
    assert spec["bucket"] == "local-intake (not S3)" and spec["provenance"] == "application"
    assert spec["encryption"]["verified"] is False
    assert spec["object_key"].startswith(f"intake/org-riverside/{spec['id']}/")
    assert any(e.type == "document.uploaded" and e.resource == spec["id"] for e in store.events.values())
    assert any(a.action == "document:upload" and a.result == "success" for a in store.audit_events())


@pytest.mark.parametrize(
    ("name", "ctype", "status", "code"),
    [
        ("scan.png", "image/png", 415, "unsupported_type"),
        ("notes.pdf", "text/plain", 415, "content_type_mismatch"),
        ("../../etc/passwd.txt", "text/plain", 422, "invalid_filename"),
        ("script.exe", "application/octet-stream", 415, "unsupported_type"),
    ],
)
def test_declared_metadata_rejected(
    client: TestClient, as_user: H, name: str, ctype: str, status: int, code: str
) -> None:
    res = client.post(
        "/api/documents/upload-requests",
        headers=as_user("u-gp"),
        json={"filename": name, "content_type": ctype, "size_bytes": 100},
    )
    assert res.status_code == status and res.json()["error"]["code"] == code


def test_oversize_rejected(client: TestClient, as_user: H) -> None:
    res = client.post(
        "/api/documents/upload-requests",
        headers=as_user("u-gp"),
        json={"filename": "big.pdf", "content_type": "application/pdf", "size_bytes": 50 * 1024 * 1024},
    )
    assert res.status_code == 413


def test_disguised_file_rejected_on_confirm(client: TestClient, as_user: H, store: InMemoryStore) -> None:
    res = upload(client, as_user("u-gp"), "fake.pdf", "application/pdf", b"MZ\x90\x00 not really a pdf" * 5)
    assert res.status_code == 422 and res.json()["error"]["code"] == "content_mismatch"
    assert any(a.action == "document:upload_rejected" for a in store.audit_events())


def test_invalid_json_rejected(client: TestClient, as_user: H) -> None:
    res = upload(client, as_user("u-gp"), "data.json", "application/json", b'{"synthetic": tru')
    assert res.status_code == 422


def test_docx_requires_word_document(client: TestClient, as_user: H) -> None:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr("word/document.xml", "<w:document>SYNTHETIC</w:document>")
    ctype = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    assert upload(client, as_user("u-gp"), "letter.docx", ctype, buf.getvalue()).status_code == 201
    buf2 = io.BytesIO()
    with zipfile.ZipFile(buf2, "w") as z:
        z.writestr("other.txt", "zip but not docx")
    assert upload(client, as_user("u-gp"), "fake.docx", ctype, buf2.getvalue()).status_code == 422


def test_size_mismatch_rejected(client: TestClient, as_user: H) -> None:
    h = as_user("u-gp")
    a = client.post(
        "/api/documents/upload-requests",
        headers=h,
        json={"filename": "a.pdf", "content_type": "application/pdf", "size_bytes": 10},
    ).json()
    res = client.put(
        a["url"].replace("http://testserver", ""), content=PDF, headers={**h, "Content-Type": "application/pdf"}
    )
    assert res.status_code == 422 and res.json()["error"]["code"] == "size_mismatch"


def test_confirm_before_upload_is_incomplete(client: TestClient, as_user: H) -> None:
    h = as_user("u-gp")
    a = client.post(
        "/api/documents/upload-requests",
        headers=h,
        json={"filename": "a.pdf", "content_type": "application/pdf", "size_bytes": 10},
    ).json()
    res = client.post("/api/documents/confirm", headers=h, json={"upload_id": a["upload_id"]})
    assert res.status_code == 409


def test_upload_authorisation_is_bound_to_requesting_user(client: TestClient, as_user: H) -> None:
    a = client.post(
        "/api/documents/upload-requests",
        headers=as_user("u-gp"),
        json={"filename": "a.pdf", "content_type": "application/pdf", "size_bytes": len(PDF)},
    ).json()
    res = client.post("/api/documents/confirm", headers=as_user("u-clinicadmin"), json={"upload_id": a["upload_id"]})
    assert res.status_code == 404


def test_specialist_and_analyst_cannot_upload(client: TestClient, as_user: H) -> None:
    body = {"filename": "a.pdf", "content_type": "application/pdf", "size_bytes": 10}
    assert client.post("/api/documents/upload-requests", headers=as_user("u-specialist"), json=body).status_code == 403
    assert client.post("/api/documents/upload-requests", headers=as_user("u-analyst"), json=body).status_code == 403


def test_s3_presigned_post_policy_is_tightly_scoped(monkeypatch: pytest.MonkeyPatch) -> None:
    # Dummy credentials: presigning is a local computation, no AWS call is made.
    monkeypatch.setenv("AWS_ACCESS_KEY_ID", "AKIDEXAMPLE")
    monkeypatch.setenv("AWS_SECRET_ACCESS_KEY", "dummy-not-a-secret")
    settings = make_settings(
        data_mode="aws",
        auth_mode="cognito",
        intake_bucket="cs-intake",
        table_name="t",
        kms_key_arn="arn:aws:kms:ap-southeast-2:111122223333:key/abc",
    )
    target = S3Storage(settings).upload_target("intake/org/spc-1/a.pdf", "application/pdf", 1234, "upl")
    assert target.url == "https://s3.ap-southeast-2.amazonaws.com/cs-intake"
    policy = json.loads(base64.b64decode(target.fields["policy"]))
    conds = json.dumps(policy["conditions"])
    assert '["eq", "$key", "intake/org/spc-1/a.pdf"]' in conds
    assert '["content-length-range", 1, 1234]' in conds
    assert '"x-amz-server-side-encryption": "aws:kms"' in conds
    assert "arn:aws:kms:ap-southeast-2:111122223333:key/abc" in conds
    fields = {k.lower(): v for k, v in target.fields.items()}
    assert target.method == "POST" and "AKIDEXAMPLE" in fields["x-amz-credential"]
    assert fields["x-amz-algorithm"] == "AWS4-HMAC-SHA256"


# --------------------------------------------------------------------------- macie


def test_synthetic_mode_reports_setup_required(client: TestClient, as_user: H) -> None:
    res = client.post(
        "/api/classification-jobs", headers=as_user("u-analyst"), json={"specimen_ids": ["spc-consent-form"]}
    )
    assert res.status_code == 503 and res.json()["error"]["code"] == "setup_required"


def test_images_cannot_be_classified(client: TestClient, as_user: H) -> None:
    res = client.post(
        "/api/classification-jobs", headers=as_user("u-analyst"), json={"specimen_ids": ["spc-scanned-image"]}
    )
    assert res.status_code == 422


def test_clinician_cannot_request_classification(client: TestClient, as_user: H) -> None:
    res = client.post("/api/classification-jobs", headers=as_user("u-gp"), json={"specimen_ids": ["spc-consent-form"]})
    assert res.status_code == 403


def macie_raw(
    fid: str = "abc123",
    key: str = "intake/org-riverside/spc-consent-form/Consent_Form.pdf",
    job: str = "macie-job-1",
    sample: bool = False,
    updated: str = "2026-11-19T01:00:00Z",
) -> dict[str, Any]:
    return {
        "id": fid,
        "type": "SensitiveData:S3Object/Personal",
        "title": "Personal info",
        "description": "d",
        "severity": {"description": "Medium", "score": 2},
        "region": "ap-southeast-2",
        "sample": sample,
        "createdAt": "2026-11-19T00:59:00Z",
        "updatedAt": updated,
        "resourcesAffected": {"s3Bucket": {"name": "cs-intake"}, "s3Object": {"key": key}},
        "classificationDetails": {
            "jobId": job,
            "result": {
                "sensitiveData": [
                    {
                        "category": "PERSONAL_INFORMATION",
                        "detections": [
                            {
                                "type": "NAME",
                                "count": 2,
                                "occurrences": {"pages": [{"pageNumber": 1, "lineRange": {"start": 3, "end": 3}}]},
                            },
                        ],
                    }
                ],
                "customDataIdentifiers": {"detections": [{"name": "CSMED_IDENTIFIER", "count": 1, "arn": "arn:x"}]},
            },
        },
    }


def test_normaliser_preserves_severity_locations_and_custom_ids() -> None:
    f = normalise_macie_finding(macie_raw(), "org-riverside", Provenance.LIVE_AWS)
    assert f.provider_severity.value == "medium" and f.triage_priority.value == "untriaged"
    assert f.specimen_id == "spc-consent-form"
    assert [d.type for d in f.detections] == ["NAME", "CUSTOM:CSMED_IDENTIFIER"]
    assert f.detections[0].occurrences[0].page_number == 1
    assert f.provenance == Provenance.LIVE_AWS


def test_sample_findings_are_labelled_as_samples() -> None:
    f = normalise_macie_finding(macie_raw(sample=True), "org-riverside", Provenance.LIVE_AWS)
    assert f.provenance == Provenance.AWS_SAMPLE


def test_malformed_finding_rejected() -> None:
    bad = macie_raw()
    del bad["resourcesAffected"]
    with pytest.raises(InvalidFinding):
        normalise_macie_finding(bad, "org-riverside", Provenance.LIVE_AWS)


def test_duplicate_ingestion_is_idempotent(store: InMemoryStore) -> None:
    f1 = normalise_macie_finding(macie_raw(), "org-riverside", Provenance.LIVE_AWS)
    r1 = ingest_finding(store, f1)
    cases_before = len(store.investigations)
    r2 = ingest_finding(store, normalise_macie_finding(macie_raw(), "org-riverside", Provenance.LIVE_AWS))
    r3 = ingest_finding(
        store, normalise_macie_finding(macie_raw(updated="2026-11-19T05:00:00Z"), "org-riverside", Provenance.LIVE_AWS)
    )
    assert (r1.outcome, r2.outcome, r3.outcome) == ("created", "duplicate_ignored", "duplicate_updated")
    assert len(store.investigations) == cases_before and r1.case_id == r2.case_id
    assert store.specimens["spc-consent-form"].classification_status.value == "classified"
    ev = [e for e in store.events.values() if e.resource == f1.id]
    assert len(ev) == 1 and ev[0].ingested_at and ev[0].ingested_at >= ev[0].occurred_at


class FakeMacie:
    live = True

    def __init__(self) -> None:
        self.status = "RUNNING"
        self.created: list[dict[str, Any]] = []

    def create_job(
        self, name: str, bucket: str, prefixes: list[str], custom_identifier_ids: list[str], client_token: str
    ) -> str:
        self.created.append({"bucket": bucket, "prefixes": prefixes})
        return "macie-job-1"

    def describe_job(self, provider_job_id: str) -> MacieJobStatus:
        return MacieJobStatus(provider_job_id, self.status, 1, None, None)

    def findings_for_job(self, provider_job_id: str) -> list[dict[str, Any]]:
        return [macie_raw(), macie_raw(), {"id": "broken"}]

    def test_custom_identifier(self, regex: str, keywords: list[str], max_distance: int, sample: str) -> int:
        return 7


def test_job_lifecycle_with_provider_adapter(store: InMemoryStore) -> None:
    macie = FakeMacie()
    client = TestClient(
        create_app(settings=make_settings(), store=store, adapters=Adapters(storage=LocalIntake(), macie=macie))
    )
    h = {"X-CareShield-Demo-User": "u-analyst"}
    job = client.post("/api/classification-jobs", headers=h, json={"specimen_ids": ["spc-consent-form"]}).json()
    assert job["status"] == "pending" and job["provider_job_id"] == "macie-job-1"
    assert macie.created[0]["prefixes"] == ["intake/org-riverside/spc-consent-form/"]

    running = client.post(f"/api/classification-jobs/{job['id']}/refresh", headers=h).json()
    assert running["job"]["status"] == "running" and running["findings_created"] == 0  # no premature results

    macie.status = "COMPLETE"
    done = client.post(f"/api/classification-jobs/{job['id']}/refresh", headers=h).json()
    assert done["job"]["status"] == "complete"
    assert (done["findings_created"], done["findings_duplicate"], done["invalid_findings"]) == (1, 1, 1)
    findings = client.get("/api/findings?specimen_id=spc-consent-form", headers=h).json()["items"]
    assert findings[0]["job_id"] == job["id"] and findings[0]["investigation_id"]

    test = client.post("/api/custom-identifiers/cid-csmed/test", headers=h, json={"sample_text": "CSMED-123456"}).json()
    assert test["engine"] == "amazon_macie" and test["match_count"] == 7


def test_fixture_jobs_cannot_be_refreshed(client: TestClient, as_user: H) -> None:
    res = client.post("/api/classification-jobs/job-0007/refresh", headers=as_user("u-analyst"))
    assert res.status_code == 409


# --------------------------------------------------------------------------- custom identifier


@pytest.mark.parametrize(
    ("text", "count"),
    [
        ("Clinic ref CSMED-123456 for review", 1),  # positive
        ("CSMED-123456 and CSMED-654321 medical reference", 2),  # multiple
        ("Order number 123456 shipped", 0),  # no identifier
        ("Part code XCSMED-1234567", 0),  # boundary false positive
        ("Ticket CSM-123456 opened", 0),  # near-miss
    ],
)
def test_custom_identifier_local_preview(client: TestClient, as_user: H, text: str, count: int) -> None:
    r = client.post(
        "/api/custom-identifiers/cid-csmed/test", headers=as_user("u-analyst"), json={"sample_text": text}
    ).json()
    assert r["engine"] == "local_regex_preview" and r["match_count"] == count
    assert all("•" in m for m in r["matches_masked"])


def test_findings_filtering(client: TestClient, as_user: H) -> None:
    h = as_user("u-analyst")
    macie = client.get("/api/findings?provider=macie", headers=h).json()["items"]
    assert macie and all(f["provider"] == "macie" for f in macie)
    high = client.get("/api/findings?severity=high", headers=h).json()["items"]
    assert [f["id"] for f in high] == ["fnd-macie-0142"]
    custom = client.get("/api/findings?detection_type=CUSTOM:CSMED_IDENTIFIER", headers=h).json()["items"]
    assert {f["id"] for f in custom} == {"fnd-macie-0142", "fnd-macie-0139"}


def test_upload_policy(client: TestClient, as_user: H) -> None:
    p = client.get("/api/upload-policy", headers=as_user("u-gp")).json()
    assert ".png" not in p["extensions"] and ".pdf" in p["extensions"]
