from __future__ import annotations

from collections.abc import Callable

import pytest
from fastapi.testclient import TestClient

from careshield.config import ConfigError
from careshield.store import InMemoryStore
from tests.conftest import make_settings

H = Callable[[str], dict[str, str]]


def test_health_is_public(client: TestClient) -> None:
    assert client.get("/api/health").json() == {"status": "ok"}


def test_unauthenticated_request_denied(client: TestClient) -> None:
    res = client.get("/api/documents")
    assert res.status_code == 401
    body = res.json()["error"]
    assert body["code"] == "unauthenticated"
    assert body["correlation_id"] == res.headers["X-Correlation-Id"]


def test_unknown_demo_identity_denied(client: TestClient) -> None:
    assert client.get("/api/me", headers={"X-CareShield-Demo-User": "u-nobody"}).status_code == 401


def test_demo_auth_refused_outside_synthetic_mode() -> None:
    with pytest.raises(ConfigError):
        make_settings(data_mode="aws", intake_bucket="b", table_name="t")


def test_correlation_id_propagates_when_valid(client: TestClient, as_user: H) -> None:
    res = client.get("/api/me", headers={**as_user("u-analyst"), "X-Correlation-Id": "test-corr-12345"})
    assert res.headers["X-Correlation-Id"] == "test-corr-12345"


def test_malformed_correlation_id_replaced(client: TestClient, as_user: H) -> None:
    res = client.get("/api/me", headers={**as_user("u-analyst"), "X-Correlation-Id": "<script>"})
    assert res.headers["X-Correlation-Id"].startswith("req-")


def test_environment_never_claims_connected_in_synthetic_mode(client: TestClient, as_user: H) -> None:
    env = client.get("/api/environment", headers=as_user("u-analyst")).json()
    assert env["synthetic"] is True and env["region"] == "ap-southeast-2"
    assert {i["status"] for i in env["integrations"]} == {"synthetic_fixture"}


def test_analyst_lists_all_org_documents_with_findings(client: TestClient, as_user: H) -> None:
    page = client.get("/api/documents", headers=as_user("u-analyst")).json()
    assert page["total"] == 5
    referral = next(i for i in page["items"] if i["specimen"]["id"] == "spc-referral-letter")
    assert referral["finding_count"] == 1 and referral["highest_severity"] == "high"
    assert all(i["specimen"]["provenance"] == "synthetic_fixture" for i in page["items"])


def test_specialist_only_sees_granted_documents_without_finding_details(client: TestClient, as_user: H) -> None:
    page = client.get("/api/documents", headers=as_user("u-specialist")).json()
    assert [i["specimen"]["id"] for i in page["items"]] == ["spc-referral-letter"]
    assert page["items"][0]["finding_count"] is None


def test_specialist_cannot_read_findings(client: TestClient, as_user: H) -> None:
    res = client.get("/api/documents/spc-referral-letter/findings", headers=as_user("u-specialist"))
    assert res.status_code == 403


def test_wrong_organisation_gets_not_found(client: TestClient, as_user: H, store: InMemoryStore) -> None:
    res = client.get("/api/investigations/CS-2026-0142", headers=as_user("u-outsider"))
    assert res.status_code == 404
    denied = [a for a in store.audit_events() if a.result == "denied"]
    assert denied and denied[-1].actor == "u-outsider"


def test_outsider_lists_no_documents(client: TestClient, as_user: H) -> None:
    assert client.get("/api/documents", headers=as_user("u-outsider")).json()["total"] == 0


def test_pagination(client: TestClient, as_user: H) -> None:
    first = client.get("/api/documents?limit=2", headers=as_user("u-analyst")).json()
    assert len(first["items"]) == 2 and first["next_cursor"]
    second = client.get(f"/api/documents?limit=2&cursor={first['next_cursor']}", headers=as_user("u-analyst")).json()
    assert {i["specimen"]["id"] for i in first["items"]}.isdisjoint({i["specimen"]["id"] for i in second["items"]})


def test_invalid_cursor_rejected(client: TestClient, as_user: H) -> None:
    res = client.get("/api/documents?cursor=!!!", headers=as_user("u-analyst"))
    assert res.status_code == 400 and res.json()["error"]["code"] == "invalid_cursor"


def test_validation_error_shape(client: TestClient, as_user: H) -> None:
    res = client.get("/api/documents?limit=1000", headers=as_user("u-analyst"))
    assert res.status_code == 422 and res.json()["error"]["code"] == "validation_error"


def test_open_case_and_timeline_order(client: TestClient, as_user: H) -> None:
    case = client.get("/api/investigations/CS-2026-0142", headers=as_user("u-analyst")).json()
    assert case["specimen"]["filename"] == "Referral_Letter.pdf"
    assert [f["id"] for f in case["findings"]] == ["fnd-macie-0142"]
    tl = client.get("/api/investigations/CS-2026-0142/timeline", headers=as_user("u-analyst")).json()
    times = [e["occurred_at"] for e in tl["events"]]
    assert times == sorted(times) and tl["ordering"] == "source_occurred_at"


def test_clinician_cannot_open_security_case(client: TestClient, as_user: H) -> None:
    assert client.get("/api/investigations/CS-2026-0142", headers=as_user("u-gp")).status_code == 403


def test_unknown_route_returns_safe_error(client: TestClient) -> None:
    res = client.get("/api/does-not-exist")
    assert res.status_code == 404 and "Traceback" not in res.text


def test_case_list_includes_owner_and_specimen(client: TestClient, as_user: H) -> None:
    items = client.get("/api/investigations", headers=as_user("u-analyst")).json()["items"]
    flagship = next(i for i in items if i["investigation"]["id"] == "CS-2026-0142")
    assert flagship["owner_name"].startswith("Jordan Hale") and flagship["specimen_filename"] == "Referral_Letter.pdf"


def test_overview_graph_is_grounded(client: TestClient, as_user: H, store: InMemoryStore) -> None:
    g = client.get("/api/graph/overview", headers=as_user("u-analyst")).json()
    ids = {n["id"] for n in g["nodes"]}
    # Every edge endpoint is a real node, and every edge is backed by a record.
    assert all(e["source"] in ids and e["target"] in ids for e in g["edges"])
    assert {e["basis"] for e in g["edges"]} == {"recorded"}
    assert {"spc-referral-letter", "fnd-macie-0142", "CS-2026-0142", "grant-142-specialist"} <= ids
    # Nodes for findings/cases only come from stored records.
    finding_nodes = {n["id"] for n in g["nodes"] if n["kind"].endswith("_finding")}
    assert finding_nodes <= set(store.findings)


def test_graph_requires_security_role(client: TestClient, as_user: H) -> None:
    assert client.get("/api/graph/overview", headers=as_user("u-specialist")).status_code == 403
