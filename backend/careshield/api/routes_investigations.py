"""Investigation (case) endpoints."""

from __future__ import annotations

from fastapi import APIRouter
from pydantic import BaseModel

from ..errors import ApiError
from ..models import (
    EvidenceReference,
    Investigation,
    InvestigationState,
    SecurityEvent,
    SecurityFinding,
    Specimen,
)
from .context import Ctx, Cursor, Limit, Page, paginate

router = APIRouter(prefix="/api/investigations")
events_router = APIRouter(prefix="/api/events")


class InvestigationDetail(BaseModel):
    investigation: Investigation
    specimen: Specimen | None
    findings: list[SecurityFinding]
    evidence: list[EvidenceReference]
    owner_name: str


class InvestigationSummary(BaseModel):
    investigation: Investigation
    owner_name: str
    specimen_filename: str | None


class Timeline(BaseModel):
    case_id: str
    events: list[SecurityEvent]
    ordering: str
    out_of_order_ingestion: list[str]  # event IDs ingested in a different order to occurrence


def get_case(ctx: Ctx, case_id: str, action: str = "case:read") -> Investigation:
    inv = ctx.store.investigations.get(case_id)
    if inv is None:
        raise ApiError(404, "not_found", "Resource not found")
    ctx.require(action, inv.id, inv.org_id, case_id=inv.id)
    return inv


@router.get("", response_model=Page[InvestigationSummary])
def list_cases(
    ctx: Ctx, limit: Limit = 50, cursor: Cursor = None, state: InvestigationState | None = None
) -> Page[InvestigationSummary]:
    ctx.require_org_action("case:read")
    s = ctx.store
    items = [
        i for i in s.investigations.values() if i.org_id == ctx.principal.org_id and (state is None or i.state == state)
    ]
    items.sort(key=lambda i: i.last_activity_at, reverse=True)
    summaries = [
        InvestigationSummary(
            investigation=i,
            owner_name=s.users[i.owner_id].display_name if i.owner_id in s.users else i.owner_id,
            specimen_filename=s.specimens[i.specimen_id].filename if i.specimen_id in s.specimens else None,
        )
        for i in items
    ]
    return paginate(summaries, limit, cursor)


@router.get("/{case_id}", response_model=InvestigationDetail)
def open_case(ctx: Ctx, case_id: str) -> InvestigationDetail:
    inv = get_case(ctx, case_id)
    s = ctx.store
    owner = s.users.get(inv.owner_id)
    return InvestigationDetail(
        investigation=inv,
        specimen=s.specimens.get(inv.specimen_id) if inv.specimen_id else None,
        findings=[s.findings[f] for f in inv.finding_ids if f in s.findings],
        evidence=[e for e in s.evidence.values() if e.case_id == inv.id],
        owner_name=owner.display_name if owner else inv.owner_id,
    )


def build_timeline(events: list[SecurityEvent], case_id: str) -> Timeline:
    by_occurrence = sorted(events, key=lambda e: (e.occurred_at, e.id))
    by_ingestion = sorted(events, key=lambda e: (e.ingested_at or e.occurred_at, e.id))
    out_of_order = [a.id for a, b in zip(by_occurrence, by_ingestion, strict=True) if a.id != b.id]
    return Timeline(
        case_id=case_id, events=by_occurrence, ordering="source_occurred_at", out_of_order_ingestion=out_of_order
    )


@router.get("/{case_id}/timeline", response_model=Timeline)
def case_timeline(ctx: Ctx, case_id: str) -> Timeline:
    inv = get_case(ctx, case_id)
    return build_timeline([e for e in ctx.store.events.values() if e.case_id == inv.id], inv.id)


@router.get("/{case_id}/evidence", response_model=list[EvidenceReference])
def case_evidence(ctx: Ctx, case_id: str) -> list[EvidenceReference]:
    inv = get_case(ctx, case_id)
    return [e for e in ctx.store.evidence.values() if e.case_id == inv.id]


@events_router.get("", response_model=Page[SecurityEvent])
def recent_events(ctx: Ctx, limit: Limit = 20, cursor: Cursor = None) -> Page[SecurityEvent]:
    ctx.require_org_action("case:read")
    items = sorted(
        (e for e in ctx.store.events.values() if e.org_id == ctx.principal.org_id),
        key=lambda e: (e.occurred_at, e.id),
        reverse=True,
    )
    return paginate(items, limit, cursor)
