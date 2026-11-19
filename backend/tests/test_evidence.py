from __future__ import annotations

from collections.abc import Callable
from typing import Any

from fastapi.testclient import TestClient

from careshield.adapters import Adapters, LocalIntake, UnavailableMacie, s3_posture
from careshield.api.app import create_app
from careshield.store import InMemoryStore
from tests.conftest import make_settings

H = Callable[[str], dict[str, str]]
SENSITIVE_TOKENS = ["CSMED-1", "CSMED-2", "1987", "Alex", "Example"]


def test_preview_is_redacted_and_aligned(client: TestClient, as_user: H) -> None:
    res = client.get("/api/documents/spc-referral-letter/preview", headers=as_user("u-analyst"))
    body = res.json()
    assert body["available"] is True and any(line["kind"] == "notice" for line in body["lines"])
    assert not any(tok in res.text for tok in SENSITIVE_TOKENS)
    anns = client.get("/api/documents/spc-referral-letter/annotations", headers=as_user("u-analyst")).json()
    label_rows = {round(line["y"], 3) for line in body["lines"] if line["kind"] == "label"}
    for a in anns:
        assert a["basis"] == "demo_fixture_coordinates" and round(a["y"], 3) in label_rows
        assert "•" in a["masked_preview"]


def test_preview_unavailable_falls_back_to_page_level(client: TestClient, as_user: H) -> None:
    body = client.get("/api/documents/spc-patient-record/preview", headers=as_user("u-analyst")).json()
    assert body["available"] is False and "page level" in body["note"]
    anns = client.get("/api/documents/spc-patient-record/annotations", headers=as_user("u-analyst")).json()
    assert [a["basis"] for a in anns] == ["macie_page_level"] and anns[0]["x"] is None


def test_clinicians_cannot_use_redacted_preview(client: TestClient, as_user: H) -> None:
    assert client.get("/api/documents/spc-referral-letter/preview", headers=as_user("u-specialist")).status_code == 403


def test_access_lens_never_infers_public_exposure(client: TestClient, as_user: H) -> None:
    a = client.get("/api/investigations/CS-2026-0142/access", headers=as_user("u-analyst")).json()
    assert a["public_access"] == "not_evaluated" and a["iam"]["status"] == "not_evaluated"
    assert [g["id"] for g in a["grants"]] == ["grant-142-specialist"]
    assert a["decisions"][0]["decision"] == "allow"


def test_encryption_lens_reports_not_evaluated_without_aws(client: TestClient, as_user: H) -> None:
    e = client.get("/api/investigations/CS-2026-0142/encryption", headers=as_user("u-analyst")).json()
    assert e["verified"] is False
    assert {c["status"] for c in e["bucket_checks"]} == {"not_evaluated"}
    assert e["object_encryption"]["kms_key_ref"] == "alias/careshield-demo-data"


def test_consent_lens_includes_disclaimer(client: TestClient, as_user: H) -> None:
    c = client.get("/api/investigations/CS-2026-0142/consent", headers=as_user("u-analyst")).json()
    assert c["consents"][0]["subject_ref"] == "SYN-PATIENT-0142"
    assert "does not imply" in c["note"]


def test_case_graph_scoped_to_case(client: TestClient, as_user: H) -> None:
    g = client.get("/api/investigations/CS-2026-0142/graph", headers=as_user("u-analyst")).json()
    ids = {n["id"] for n in g["nodes"]}
    assert "CS-2026-0142" in ids and "CS-2026-0138" not in ids and "fnd-macie-0138" not in ids


def test_add_note_records_event_and_audit(client: TestClient, as_user: H, store: InMemoryStore) -> None:
    res = client.post(
        "/api/investigations/CS-2026-0142/notes", headers=as_user("u-analyst"), json={"note": "Checked prefix"}
    )
    assert res.status_code == 201
    assert any(
        e.type == "review.note_added" and e.case_id == "CS-2026-0142" and e.provenance.value == "application"
        for e in store.events.values()
    )
    assert store.audit_events()[-1].action == "case:note"


def test_empty_note_rejected(client: TestClient, as_user: H) -> None:
    assert (
        client.post(
            "/api/investigations/CS-2026-0142/notes", headers=as_user("u-analyst"), json={"note": ""}
        ).status_code
        == 422
    )


def test_status_transitions_and_close_permission(client: TestClient, as_user: H) -> None:
    url = "/api/investigations/CS-2026-0142/status"
    ok = client.patch(url, headers=as_user("u-analyst"), json={"state": "contained", "reason": "Access verified"})
    assert ok.status_code == 200
    bad = client.patch(url, headers=as_user("u-analyst"), json={"state": "open", "reason": "nope"})
    assert bad.status_code == 409
    analyst_close = client.patch(url, headers=as_user("u-analyst"), json={"state": "closed", "reason": "done"})
    assert analyst_close.status_code == 403
    admin_close = client.patch(url, headers=as_user("u-secadmin"), json={"state": "closed", "reason": "done"})
    assert admin_close.status_code == 200
    reviews = client.get("/api/investigations/CS-2026-0142/reviews", headers=as_user("u-analyst")).json()
    assert reviews[-1]["note"].startswith("Status contained → closed")


class FakeS3:
    def __init__(self, fail: dict[str, str] | None = None) -> None:
        self.fail = fail or {}

    def _maybe(self, op: str) -> None:
        from botocore.exceptions import ClientError

        if op in self.fail:
            raise ClientError({"Error": {"Code": self.fail[op], "Message": "x"}}, op)

    def get_public_access_block(self, Bucket: str) -> dict[str, Any]:
        self._maybe("pab")
        return {
            "PublicAccessBlockConfiguration": dict.fromkeys(
                ("BlockPublicAcls", "IgnorePublicAcls", "BlockPublicPolicy", "RestrictPublicBuckets"), True
            )
        }

    def get_bucket_encryption(self, Bucket: str) -> dict[str, Any]:
        self._maybe("enc")
        return {
            "ServerSideEncryptionConfiguration": {
                "Rules": [
                    {"ApplyServerSideEncryptionByDefault": {"SSEAlgorithm": "aws:kms", "KMSMasterKeyID": "arn:key"}}
                ]
            }
        }

    def get_bucket_versioning(self, Bucket: str) -> dict[str, Any]:
        return {"Status": "Enabled"}

    def get_bucket_policy_status(self, Bucket: str) -> dict[str, Any]:
        self._maybe("policy")
        return {"PolicyStatus": {"IsPublic": False}}


def test_posture_checks_pass_fail_and_not_evaluated() -> None:
    assert {c.status for c in s3_posture(FakeS3(), "b")} == {"passed"}
    checks = {
        c.key: c.status
        for c in s3_posture(
            FakeS3({"pab": "AccessDenied", "enc": "ServerSideEncryptionConfigurationNotFoundError"}), "b"
        )
    }
    assert checks["s3_public_access_block"] == "not_evaluated"  # unreadable is never "passed"
    assert checks["s3_default_encryption"] == "failed"


def test_live_posture_feeds_access_lens(store: InMemoryStore) -> None:
    class LiveStorage(LocalIntake):
        def posture(self, bucket: str) -> list[Any]:
            return s3_posture(FakeS3(), bucket)

    client = TestClient(
        create_app(
            settings=make_settings(),
            store=store,
            adapters=Adapters(storage=LiveStorage(live=True), macie=UnavailableMacie()),
        )
    )
    a = client.get("/api/investigations/CS-2026-0142/access", headers={"X-CareShield-Demo-User": "u-analyst"}).json()
    assert a["public_access"] == "not_public_verified" and a["iam"]["status"] == "verified"
