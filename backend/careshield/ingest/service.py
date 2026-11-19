"""Idempotent finding ingestion shared by the API refresh path and EventBridge Lambda."""

from __future__ import annotations

import uuid
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Literal

from ..models import (
    ClassificationStatus,
    EventSource,
    EvidenceKind,
    EvidenceReference,
    FindingProvider,
    Investigation,
    InvestigationState,
    Provenance,
    SecurityEvent,
    SecurityFinding,
    Severity,
    TriagePriority,
)
from ..store import InMemoryStore

_PRIORITY = {
    Severity.CRITICAL: TriagePriority.P1,
    Severity.HIGH: TriagePriority.P2,
    Severity.MEDIUM: TriagePriority.P3,
    Severity.LOW: TriagePriority.P4,
    Severity.INFORMATIONAL: TriagePriority.P4,
}
_SOURCE = {
    FindingProvider.MACIE: EventSource.MACIE,
    FindingProvider.GUARDDUTY: EventSource.GUARDDUTY,
    FindingProvider.SECURITY_HUB: EventSource.SECURITY_HUB,
}


@dataclass(frozen=True)
class IngestResult:
    outcome: Literal["created", "duplicate_updated", "duplicate_ignored"]
    finding_id: str
    case_id: str | None


def _now() -> datetime:
    return datetime.now(UTC)


def ingest_finding(store: InMemoryStore, finding: SecurityFinding, now: datetime | None = None) -> IngestResult:
    now = now or _now()
    with store.lock:
        existing = next(
            (
                f
                for f in store.findings.values()
                if f.provider == finding.provider and f.provider_finding_id == finding.provider_finding_id
            ),
            None,
        )
        if existing is not None:
            # Same underlying provider finding: never create a second case.
            if finding.last_observed_at > existing.last_observed_at:
                existing.last_observed_at = finding.last_observed_at
                existing.detections = finding.detections or existing.detections
                return IngestResult("duplicate_updated", existing.id, existing.investigation_id)
            return IngestResult("duplicate_ignored", existing.id, existing.investigation_id)

        # Map provider job id → CareShield job id.
        if finding.job_id:
            local_job = next((j for j in store.jobs.values() if j.provider_job_id == finding.job_id), None)
            finding.job_id = local_job.id if local_job else finding.job_id

        finding.triage_priority = _PRIORITY[finding.provider_severity]
        corr = f"corr-{uuid.uuid4().hex[:12]}"
        case = None
        if finding.specimen_id and finding.specimen_id in store.specimens:
            spec = store.specimens[finding.specimen_id]
            if spec.org_id != finding.org_id:
                raise ValueError("finding organisation does not match specimen organisation")
            spec.classification_status = ClassificationStatus.CLASSIFIED
            case = next(
                (
                    c
                    for c in store.investigations.values()
                    if c.specimen_id == spec.id and c.state != InvestigationState.CLOSED
                ),
                None,
            )
        if case is None:
            case = Investigation(
                id=f"CS-{now.year}-{uuid.uuid4().hex[:4].upper()}",
                org_id=finding.org_id,
                title=finding.title[:140],
                specimen_id=finding.specimen_id if finding.specimen_id in store.specimens else None,
                finding_ids=[],
                finding_source=finding.provider,
                priority=finding.triage_priority,
                owner_id="u-analyst",
                state=InvestigationState.OPEN,
                created_at=now,
                last_activity_at=now,
                provenance=Provenance.APPLICATION,
            )
            store.investigations[case.id] = case
            created_evt = f"evt-{uuid.uuid4().hex[:12]}"
            store.events[created_evt] = SecurityEvent(
                id=created_evt,
                org_id=finding.org_id,
                case_id=case.id,
                correlation_id=corr,
                type="investigation.created",
                source=EventSource.APPLICATION,
                occurred_at=now,
                ingested_at=now,
                summary=f"Investigation {case.id} opened from {finding.provider.value} finding",
                actor="system",
                resource=case.id,
                provenance=Provenance.APPLICATION,
            )
        finding.investigation_id = case.id
        case.finding_ids.append(finding.id)
        case.last_activity_at = now
        store.findings[finding.id] = finding
        store.ingested_provider_ids.add(finding.provider_finding_id)

        ev_id = f"EV-{uuid.uuid4().hex[:8].upper()}"
        store.evidence[ev_id] = EvidenceReference(
            id=ev_id,
            org_id=finding.org_id,
            case_id=case.id,
            kind=EvidenceKind.FINDING,
            target_id=finding.id,
            label=f"{finding.provider.value} finding",
            summary=", ".join(f"{d.type} ×{d.count}" for d in finding.detections) or finding.type,
            provenance=finding.provenance,
        )
        eid = f"evt-{uuid.uuid4().hex[:12]}"
        store.events[eid] = SecurityEvent(
            id=eid,
            org_id=finding.org_id,
            case_id=case.id,
            correlation_id=corr,
            type="finding.published",
            source=_SOURCE[finding.provider],
            occurred_at=finding.first_observed_at,
            ingested_at=now,
            summary=f"{finding.provider.value} published {finding.type}",
            resource=finding.id,
            evidence_ids=[ev_id],
            provenance=finding.provenance,
        )
        return IngestResult("created", finding.id, case.id)
