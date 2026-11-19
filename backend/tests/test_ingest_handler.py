from __future__ import annotations

from typing import Any

import pytest

from careshield.handlers.ingest import make_handler, process_event
from careshield.store import InMemoryStore
from tests.test_discovery import macie_raw


def eb_event(
    detail: Any, source: str = "aws.macie", dtype: str = "Macie Finding", account: str = "111122223333"
) -> dict[str, Any]:
    return {
        "id": "evt-1",
        "source": source,
        "detail-type": dtype,
        "account": account,
        "region": "ap-southeast-2",
        "detail": detail,
    }


def test_valid_event_creates_finding_and_case(store: InMemoryStore) -> None:
    out = process_event(eb_event(macie_raw(fid="eb-1")), store, "org-riverside")
    assert out["status"] == "created" and out["case_id"] in store.investigations


def test_replayed_event_is_idempotent(store: InMemoryStore) -> None:
    handler = make_handler(lambda: store, "org-riverside")
    first = handler(eb_event(macie_raw(fid="eb-2")), None)
    second = handler(eb_event(macie_raw(fid="eb-2")), None)
    assert first["status"] == "created" and second["status"] == "duplicate_ignored"
    assert sum(f.provider_finding_id == "eb-2" for f in store.findings.values()) == 1


@pytest.mark.parametrize(
    "event",
    [
        eb_event(macie_raw(), source="custom.attacker"),
        eb_event(macie_raw(), dtype="Something Else"),
        eb_event("not-an-object"),
        eb_event({"id": "x"}),
    ],
)
def test_forged_or_malformed_events_rejected(store: InMemoryStore, event: dict[str, Any]) -> None:
    before = len(store.findings)
    assert process_event(event, store, "org-riverside")["status"] == "rejected"
    assert len(store.findings) == before


def test_account_mismatch_rejected(store: InMemoryStore, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("EXPECTED_ACCOUNT_ID", "999999999999")
    assert process_event(eb_event(macie_raw(fid="eb-3")), store, "org-riverside")["status"] == "rejected"


def test_unexpected_failures_propagate_for_retry(store: InMemoryStore) -> None:
    class Boom(InMemoryStore):
        @property
        def lock(self) -> Any:
            raise RuntimeError("DynamoDB unavailable")

    with pytest.raises(RuntimeError):
        process_event(eb_event(macie_raw(fid="eb-4")), Boom.seeded(), "org-riverside")
