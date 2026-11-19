from __future__ import annotations

from collections.abc import Callable
from typing import Any

import pytest
from fastapi.testclient import TestClient

from careshield.handlers.ingest import process_event
from careshield.ingest.macie import InvalidFinding
from careshield.ingest.threats import gd_severity, normalise_guardduty_finding, normalise_securityhub_finding
from careshield.models import Provenance
from careshield.store import InMemoryStore

H = Callable[[str], dict[str, str]]


def gd_raw(fid: str = "gd123", sample: bool = True, score: float = 5.0) -> dict[str, Any]:
    return {
        "id": fid,
        "type": "Policy:S3/BucketBlockPublicAccessDisabled",
        "severity": score,
        "region": "ap-southeast-2",
        "title": "Block Public Access disabled",
        "description": "d",
        "createdAt": "2026-11-19T00:00:00Z",
        "updatedAt": "2026-11-19T00:10:00Z",
        "resource": {"resourceType": "S3Bucket", "s3BucketDetails": [{"name": "cs-intake"}]},
        "service": {
            "additionalInfo": {"sample": sample},
            "eventFirstSeen": "2026-11-19T00:00:00Z",
            "eventLastSeen": "2026-11-19T00:10:00Z",
            "archived": False,
        },
    }


def sh_raw(arn: str, product: str = "Security Hub") -> dict[str, Any]:
    return {
        "Id": arn,
        "Title": "S3.5 should require SSL",
        "Severity": {"Label": "MEDIUM"},
        "Types": ["Software and Configuration Checks"],
        "Resources": [{"Type": "AwsS3Bucket", "Id": "arn:aws:s3:::cs-intake", "Region": "ap-southeast-2"}],
        "CreatedAt": "2026-11-19T00:00:00Z",
        "UpdatedAt": "2026-11-19T00:05:00Z",
        "Workflow": {"Status": "NOTIFIED"},
        "ProductFields": {"aws/securityhub/ProductName": product},
    }


@pytest.mark.parametrize(("score", "sev"), [(2.0, "low"), (5.5, "medium"), (8.0, "high"), (9.5, "critical")])
def test_guardduty_severity_bands(score: float, sev: str) -> None:
    assert gd_severity(score).value == sev


def test_guardduty_samples_are_labelled() -> None:
    f = normalise_guardduty_finding(gd_raw(), "org-riverside", Provenance.LIVE_AWS)
    assert f.provenance == Provenance.AWS_SAMPLE and f.title.startswith("[SAMPLE]")
    assert f.resource.type == "AWS::S3::Bucket" and f.resource.identifier == "cs-intake"
    real = normalise_guardduty_finding(gd_raw(sample=False), "org-riverside", Provenance.LIVE_AWS)
    assert real.provenance == Provenance.LIVE_AWS and not real.title.startswith("[SAMPLE]")


def test_security_hub_copy_of_guardduty_dedupes(store: InMemoryStore) -> None:
    gd = {"id": "e1", "source": "aws.guardduty", "detail-type": "GuardDuty Finding", "detail": gd_raw(fid="dup1")}
    arn = "arn:aws:guardduty:ap-southeast-2:111122223333:detector/abc/finding/dup1"
    sh = {
        "id": "e2",
        "source": "aws.securityhub",
        "detail-type": "Security Hub Findings - Imported",
        "detail": {"findings": [sh_raw(arn, product="GuardDuty")]},
    }
    cases = len(store.investigations)
    assert process_event(gd, store, "org-riverside")["status"] == "created"
    assert process_event(sh, store, "org-riverside")["status"].startswith("duplicate")
    assert len(store.investigations) == cases + 1


def test_native_security_hub_finding_keeps_source_identifier(store: InMemoryStore) -> None:
    arn = "arn:aws:securityhub:ap-southeast-2:111122223333:subscription/aws-foundational/v/1.0.0/S3.5/finding/x1"
    f = normalise_securityhub_finding(sh_raw(arn), "org-riverside", Provenance.LIVE_AWS)
    assert f.provider.value == "security_hub" and f.provider_finding_id == arn and f.workflow_status.value == "notified"


def test_malformed_security_hub_rejected() -> None:
    with pytest.raises(InvalidFinding):
        normalise_securityhub_finding({"Id": "x"}, "org-riverside", Provenance.LIVE_AWS)


def test_queue_filters_search_and_sort(client: TestClient, as_user: H) -> None:
    h = as_user("u-analyst")
    q = client.get("/api/threats/findings", headers=h).json()["items"]
    assert {f["provider"] for f in q} == {"guardduty", "security_hub"}
    assert [f["id"] for f in client.get("/api/threats/findings?q=S3.5", headers=h).json()["items"]] == ["fnd-sh-0146"]
    by_sev = client.get("/api/threats/findings?sort=severity", headers=h).json()["items"]
    assert by_sev[0]["provider_severity"] == "medium"
    assert client.get("/api/threats/findings?provider=guardduty", headers=h).json()["total"] == 1


def test_threats_denied_to_clinicians(client: TestClient, as_user: H) -> None:
    assert client.get("/api/threats/findings", headers=as_user("u-gp")).status_code == 403


def test_detail_and_attack_path(client: TestClient, as_user: H) -> None:
    h = as_user("u-analyst")
    d = client.get("/api/threats/findings/fnd-gd-0145", headers=h).json()
    assert [r["id"] for r in d["related_findings"]] == ["fnd-sh-0146"]
    g = client.get("/api/threats/findings/fnd-gd-0145/graph", headers=h).json()
    ids = {n["id"] for n in g["nodes"]}
    assert {"fnd-gd-0145", "fnd-sh-0146", "CS-2026-0145"} <= ids
    assert all(e["basis"] == "recorded" for e in g["edges"])
    assert any("No CareShield specimens" in n for n in g["notes"])


def test_inferred_edges_marked_when_specimens_in_bucket(client: TestClient, as_user: H, store: InMemoryStore) -> None:
    store.findings["fnd-gd-0145"].resource.identifier = "careshield-demo-intake-synthetic"
    g = client.get("/api/threats/findings/fnd-gd-0145/graph", headers=as_user("u-analyst")).json()
    inferred = [e for e in g["edges"] if e["basis"] == "inferred"]
    assert inferred and all("unverified" in e["meaning"] for e in inferred)


def test_triage_updates_local_workflow_and_audits(client: TestClient, as_user: H, store: InMemoryStore) -> None:
    r = client.patch(
        "/api/threats/findings/fnd-gd-0145/triage", headers=as_user("u-analyst"), json={"workflow_status": "notified"}
    )
    assert r.status_code == 200 and r.json()["provider_severity"] == "low"  # provider severity untouched
    assert store.audit_events()[-1].action == "finding:triage"


def test_sample_generation_requires_admin_and_aws(client: TestClient, as_user: H) -> None:
    assert client.post("/api/threats/samples", headers=as_user("u-analyst")).status_code == 403
    r = client.post("/api/threats/samples", headers=as_user("u-secadmin"))
    assert r.status_code == 503 and r.json()["error"]["code"] == "setup_required"


def test_posture_never_reports_passed_without_evidence(client: TestClient, as_user: H) -> None:
    p = client.get("/api/posture", headers=as_user("u-analyst")).json()
    assert {c["status"] for c in p["checks"]} == {"not_evaluated"}
    assert "score" not in p
