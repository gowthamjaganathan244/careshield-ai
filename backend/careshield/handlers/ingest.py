"""EventBridge → Lambda finding ingestion (Workflows A and B).

* Only events from expected AWS sources / detail-types are accepted.
  EventBridge rules also filter on source, and events on the default bus with
  an ``aws.*`` source can only be emitted by AWS services, which limits forgery.
* Schema-invalid events are logged (without sensitive content) and dropped —
  retrying a malformed event cannot succeed.
* Any other failure is raised so Lambda/EventBridge retry and finally route the
  event to the dead-letter queue.
* Ingestion is idempotent on the provider finding ID.
"""

from __future__ import annotations

import json
import logging
import os
from collections.abc import Callable
from typing import Any

from ..ingest.macie import InvalidFinding, normalise_macie_finding
from ..ingest.service import ingest_finding
from ..ingest.threats import normalise_guardduty_finding, normalise_securityhub_finding
from ..models import Provenance, SecurityFinding
from ..store import InMemoryStore

log = logging.getLogger("careshield.ingest")
log.setLevel(logging.INFO)

ACCEPTED = {
    ("aws.macie", "Macie Finding"),
    ("aws.guardduty", "GuardDuty Finding"),
    ("aws.securityhub", "Security Hub Findings - Imported"),
}


class RejectedEvent(ValueError):
    pass


def _validate_envelope(event: dict[str, Any]) -> tuple[str, str, dict[str, Any]]:
    if not isinstance(event, dict):
        raise RejectedEvent("event is not an object")
    source, dtype, detail = event.get("source"), event.get("detail-type"), event.get("detail")
    if (source, dtype) not in ACCEPTED:
        raise RejectedEvent(f"unexpected source/detail-type: {source!r}/{dtype!r}")
    if not isinstance(detail, dict):
        raise RejectedEvent("detail is not an object")
    expected_account = os.environ.get("EXPECTED_ACCOUNT_ID")
    if expected_account and event.get("account") != expected_account:
        raise RejectedEvent("event account does not match this deployment")
    return str(source), str(dtype), detail


def _normalise(source: str, detail: dict[str, Any], org_id: str) -> list[SecurityFinding]:
    if source == "aws.macie":
        return [normalise_macie_finding(detail, org_id, Provenance.LIVE_AWS)]
    if source == "aws.guardduty":
        return [normalise_guardduty_finding(detail, org_id, Provenance.LIVE_AWS)]
    findings = detail.get("findings")
    if not isinstance(findings, list) or not findings:
        raise InvalidFinding("Security Hub event has no findings")
    return [normalise_securityhub_finding(f, org_id, Provenance.LIVE_AWS) for f in findings]


def process_event(event: dict[str, Any], store: InMemoryStore, org_id: str) -> dict[str, Any]:
    try:
        source, _, detail = _validate_envelope(event)
        findings = _normalise(source, detail, org_id)
    except (RejectedEvent, InvalidFinding) as exc:
        log.warning(json.dumps({"msg": "event rejected", "reason": str(exc), "event_id": event.get("id")}))
        return {"status": "rejected", "reason": str(exc)}
    results = [ingest_finding(store, f) for f in findings]
    for r in results:
        log.info(
            json.dumps(
                {
                    "msg": "finding ingested",
                    "outcome": r.outcome,
                    "finding_id": r.finding_id,
                    "case_id": r.case_id,
                    "event_id": event.get("id"),
                    "source": source,
                }
            )
        )
    first = results[0]
    return {
        "status": first.outcome,
        "finding_id": first.finding_id,
        "case_id": first.case_id,
        "results": [r.outcome for r in results],
    }


def make_handler(
    get_store: Callable[[], InMemoryStore], org_id: str
) -> Callable[[dict[str, Any], Any], dict[str, Any]]:
    def handler(event: dict[str, Any], context: Any) -> dict[str, Any]:
        return process_event(event, get_store(), org_id)

    return handler
