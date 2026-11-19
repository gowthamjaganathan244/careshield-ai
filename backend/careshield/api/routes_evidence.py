"""Evidence Theatre data: redacted preview, lens evidence, exposure trace, review actions."""

from __future__ import annotations

import uuid
from datetime import UTC, datetime
from typing import Literal

from fastapi import APIRouter, Request
from pydantic import BaseModel, Field

from ..adapters import Adapters, PostureCheck
from ..authz import ROLE_ACTIONS
from ..errors import ApiError
from ..models import (
    AuditEvent,
    AuthorisationDecision,
    ConsentRecord,
    EncryptionInfo,
    EventSource,
    InvestigationState,
    PreviewLine,
    Provenance,
    ReferralAccessGrant,
    ReviewDecision,
    SecurityEvent,
)
from .context import Ctx
from .routes_graph import Graph, build_overview
from .routes_investigations import get_case

router = APIRouter(prefix="/api")


def _now() -> datetime:
    return datetime.now(UTC)


# --------------------------------------------------------------------------- preview


class DocumentPreview(BaseModel):
    specimen_id: str
    available: bool
    pages: int
    lines: list[PreviewLine]
    note: str


@router.get("/documents/{specimen_id}/preview", response_model=DocumentPreview)
def document_preview(ctx: Ctx, specimen_id: str) -> DocumentPreview:
    spec = ctx.store.specimens.get(specimen_id)
    if spec is None:
        raise ApiError(404, "not_found", "Resource not found")
    ctx.require("document:view_redacted", spec.id, spec.org_id)
    lines = ctx.store.previews.get(spec.id)
    if not lines:
        return DocumentPreview(
            specimen_id=spec.id,
            available=False,
            pages=spec.pages,
            lines=[],
            note="No validated redacted rendering for this document. Findings are shown at document/page level.",
        )
    return DocumentPreview(
        specimen_id=spec.id,
        available=True,
        pages=spec.pages,
        lines=lines,
        note="Redacted synthetic rendering. Sensitive values are masked and never sent to the browser.",
    )


# --------------------------------------------------------------------------- lenses


class PolicySummary(BaseModel):
    action: str
    roles: list[str]
    conditions: str


class IamCheck(BaseModel):
    status: Literal["verified", "not_evaluated"]
    detail: str


class AccessEvidence(BaseModel):
    specimen_id: str | None
    owner_id: str | None
    grants: list[ReferralAccessGrant]
    decisions: list[AuthorisationDecision]
    application_policy: list[PolicySummary]
    iam: IamCheck
    public_access: Literal["not_public_verified", "not_evaluated"]
    note: str


@router.get("/investigations/{case_id}/access", response_model=AccessEvidence)
def access_evidence(ctx: Ctx, case_id: str, request: Request) -> AccessEvidence:
    inv = get_case(ctx, case_id)
    s = ctx.store
    spec = s.specimens.get(inv.specimen_id) if inv.specimen_id else None
    sid = spec.id if spec else None
    a: Adapters = request.app.state.adapters
    posture = a.storage.posture(spec.bucket) if spec and a.storage.live else []
    pab = next((c for c in posture if c.key == "s3_public_access_block"), None)
    return AccessEvidence(
        specimen_id=sid,
        owner_id=spec.owner_id if spec else None,
        grants=[g for g in s.grants.values() if g.specimen_id == sid],
        decisions=sorted((d for d in s.decisions.values() if d.resource_id == sid), key=lambda d: d.evaluated_at),
        application_policy=[
            PolicySummary(
                action="document:view",
                roles=sorted(r.value for r in ROLE_ACTIONS["document:view"]),
                conditions="Owner, or specialist with an active, unexpired referral grant (checked per request)",
            ),
            PolicySummary(
                action="document:view_redacted",
                roles=sorted(r.value for r in ROLE_ACTIONS["document:view_redacted"]),
                conditions="Redacted rendering only; raw values never returned",
            ),
        ],
        iam=IamCheck(
            status="verified" if posture else "not_evaluated",
            detail="IAM/S3 configuration read live from AWS"
            if posture
            else "Not evaluated — AWS not connected. Sensitive data alone does not imply public exposure.",
        ),
        public_access="not_public_verified" if pab and pab.status == "passed" else "not_evaluated",
        note="Access shown here is application-mediated authorisation. No public access is inferred from findings.",
    )


class EncryptionEvidence(BaseModel):
    specimen_id: str | None
    object_encryption: EncryptionInfo | None
    bucket_checks: list[PostureCheck]
    verified: bool
    note: str


@router.get("/investigations/{case_id}/encryption", response_model=EncryptionEvidence)
def encryption_evidence(ctx: Ctx, case_id: str, request: Request) -> EncryptionEvidence:
    inv = get_case(ctx, case_id)
    spec = ctx.store.specimens.get(inv.specimen_id) if inv.specimen_id else None
    a: Adapters = request.app.state.adapters
    checks = a.storage.posture(spec.bucket) if spec and a.storage.live else []
    if not checks:
        checks = [
            PostureCheck(k, label, "not_evaluated", "AWS not connected")
            for k, label in (
                ("s3_default_encryption", "Default encryption is SSE-KMS"),
                ("s3_public_access_block", "S3 Block Public Access (bucket)"),
                ("s3_versioning", "Object versioning"),
                ("s3_policy_not_public", "Bucket policy not public"),
            )
        ]
    verified = bool(spec and spec.encryption.verified)
    return EncryptionEvidence(
        specimen_id=spec.id if spec else None,
        object_encryption=spec.encryption if spec else None,
        bucket_checks=checks,
        verified=verified,
        note="Key references only — no key material is ever retrieved or displayed.",
    )


class ConsentEvidence(BaseModel):
    consents: list[ConsentRecord]
    grants: list[ReferralAccessGrant]
    decisions: list[AuthorisationDecision]
    note: str


@router.get("/investigations/{case_id}/consent", response_model=ConsentEvidence)
def consent_evidence(ctx: Ctx, case_id: str) -> ConsentEvidence:
    inv = get_case(ctx, case_id)
    s = ctx.store
    sid = inv.specimen_id
    return ConsentEvidence(
        consents=[c for c in s.consents.values() if c.specimen_id == sid],
        grants=[g for g in s.grants.values() if g.specimen_id == sid],
        decisions=sorted((d for d in s.decisions.values() if d.resource_id == sid), key=lambda d: d.evaluated_at),
        note="Synthetic, application-specific access-withdrawal scenario. It does not imply that all Australian "
        "GP-to-specialist referrals legally require express patient consent.",
    )


@router.get("/investigations/{case_id}/graph", response_model=Graph)
def case_graph(ctx: Ctx, case_id: str) -> Graph:
    inv = get_case(ctx, case_id)
    return build_overview(ctx.store, inv.org_id, case_id=inv.id)


# --------------------------------------------------------------------------- review actions


class NoteIn(BaseModel):
    note: str = Field(min_length=1, max_length=2000)


@router.get("/investigations/{case_id}/reviews", response_model=list[ReviewDecision])
def list_reviews(ctx: Ctx, case_id: str) -> list[ReviewDecision]:
    inv = get_case(ctx, case_id)
    return sorted((r for r in ctx.store.reviews.values() if r.case_id == inv.id), key=lambda r: r.created_at)


def _record(ctx: Ctx, case_id: str, etype: str, summary: str, action: str) -> None:
    now = _now()
    eid = f"evt-{uuid.uuid4().hex[:12]}"
    ctx.store.events[eid] = SecurityEvent(
        id=eid,
        org_id=ctx.principal.org_id,
        case_id=case_id,
        correlation_id=ctx.correlation_id,
        type=etype,
        source=EventSource.REVIEWER,
        occurred_at=now,
        ingested_at=now,
        summary=summary,
        actor=ctx.principal.id,
        resource=case_id,
        provenance=Provenance.APPLICATION,
    )
    ctx.store.append_audit(
        AuditEvent(
            id=f"aud-{uuid.uuid4().hex[:12]}",
            org_id=ctx.principal.org_id,
            timestamp=now,
            actor=ctx.principal.id,
            resource=case_id,
            action=action,
            result="success",
            source=EventSource.APPLICATION,
            case_id=case_id,
            correlation_id=ctx.correlation_id,
        )
    )


@router.post("/investigations/{case_id}/notes", response_model=ReviewDecision, status_code=201)
def add_note(ctx: Ctx, case_id: str, body: NoteIn) -> ReviewDecision:
    inv = get_case(ctx, case_id, action="case:note")
    review = ReviewDecision(
        id=f"rev-{uuid.uuid4().hex[:12]}",
        org_id=inv.org_id,
        case_id=inv.id,
        reviewer_id=ctx.principal.id,
        decision="note",
        note=body.note.strip(),
        created_at=_now(),
    )
    with ctx.store.lock:
        ctx.store.reviews[review.id] = review
        inv.last_activity_at = review.created_at
    _record(ctx, inv.id, "review.note_added", "Review note added", "case:note")
    return review


_TRANSITIONS: dict[InvestigationState, set[InvestigationState]] = {
    InvestigationState.OPEN: {InvestigationState.TRIAGE, InvestigationState.IN_REVIEW},
    InvestigationState.TRIAGE: {InvestigationState.IN_REVIEW, InvestigationState.OPEN},
    InvestigationState.IN_REVIEW: {InvestigationState.CONTAINED, InvestigationState.TRIAGE, InvestigationState.CLOSED},
    InvestigationState.CONTAINED: {InvestigationState.CLOSED, InvestigationState.IN_REVIEW},
    InvestigationState.CLOSED: {InvestigationState.IN_REVIEW},
}


class StatusIn(BaseModel):
    state: InvestigationState
    reason: str = Field(min_length=3, max_length=500)


@router.patch("/investigations/{case_id}/status", response_model=ReviewDecision)
def update_status(ctx: Ctx, case_id: str, body: StatusIn) -> ReviewDecision:
    # Closing requires the dedicated case:close permission (security administrators only).
    action = "case:close" if body.state == InvestigationState.CLOSED else "case:update"
    inv = get_case(ctx, case_id, action=action)
    if body.state not in _TRANSITIONS[inv.state]:
        raise ApiError(409, "invalid_transition", f"Cannot move a case from {inv.state.value} to {body.state.value}")
    previous = inv.state
    review = ReviewDecision(
        id=f"rev-{uuid.uuid4().hex[:12]}",
        org_id=inv.org_id,
        case_id=inv.id,
        reviewer_id=ctx.principal.id,
        decision="approve",
        note=f"Status {previous.value} → {body.state.value}: {body.reason.strip()}",
        target_id=inv.id,
        created_at=_now(),
    )
    with ctx.store.lock:
        inv.state = body.state
        inv.last_activity_at = review.created_at
        ctx.store.reviews[review.id] = review
    _record(
        ctx, inv.id, "investigation.status_changed", f"Status changed {previous.value} → {body.state.value}", action
    )
    return review
