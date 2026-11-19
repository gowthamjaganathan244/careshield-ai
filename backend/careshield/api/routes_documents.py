"""Document (specimen) metadata endpoints. Upload & access added in Phase 2."""

from __future__ import annotations

from fastapi import APIRouter
from pydantic import BaseModel

from ..auth import Principal
from ..errors import ApiError
from ..models import Annotation, ClassificationStatus, GrantStatus, Role, SecurityFinding, Specimen
from .context import Ctx, Cursor, Limit, Page, paginate

router = APIRouter(prefix="/api/documents")


class SpecimenSummary(BaseModel):
    specimen: Specimen
    # Finding details are only included for security roles (None otherwise).
    finding_count: int | None
    highest_severity: str | None
    investigation_id: str | None


_SEV_ORDER = ["informational", "low", "medium", "high", "critical"]


def visible_to(ctx: Ctx, principal: Principal, spec: Specimen) -> bool:
    """Least-privilege listing scope (authorisation is still checked per action)."""
    if spec.org_id != principal.org_id:
        return False
    if principal.has(Role.SECURITY_ADMIN, Role.SECURITY_ANALYST, Role.CLINIC_ADMIN):
        return True
    if principal.has(Role.REFERRING_CLINICIAN) and spec.owner_id == principal.id:
        return True
    if principal.has(Role.SPECIALIST):
        return any(
            g.specimen_id == spec.id and g.grantee_id == principal.id and g.status == GrantStatus.ACTIVE
            for g in ctx.store.grants.values()
        )
    return False


def _summary(ctx: Ctx, spec: Specimen) -> SpecimenSummary:
    if not ctx.principal.has(Role.SECURITY_ADMIN, Role.SECURITY_ANALYST):
        return SpecimenSummary(specimen=spec, finding_count=None, highest_severity=None, investigation_id=None)
    findings = [f for f in ctx.store.findings.values() if f.specimen_id == spec.id]
    sev = max((f.provider_severity.value for f in findings), key=_SEV_ORDER.index, default=None)
    inv = next((i.id for i in ctx.store.investigations.values() if i.specimen_id == spec.id), None)
    return SpecimenSummary(specimen=spec, finding_count=len(findings), highest_severity=sev, investigation_id=inv)


def get_specimen(ctx: Ctx, specimen_id: str) -> Specimen:
    spec = ctx.store.specimens.get(specimen_id)
    if spec is None:
        raise ApiError(404, "not_found", "Resource not found")
    return spec


@router.get("", response_model=Page[SpecimenSummary])
def list_documents(
    ctx: Ctx, limit: Limit = 50, cursor: Cursor = None, status: ClassificationStatus | None = None
) -> Page[SpecimenSummary]:
    ctx.require_org_action("document:list")
    items = [
        s
        for s in ctx.store.specimens.values()
        if visible_to(ctx, ctx.principal, s) and (status is None or s.classification_status == status)
    ]
    items.sort(key=lambda s: s.uploaded_at, reverse=True)
    return paginate([_summary(ctx, s) for s in items], limit, cursor)


@router.get("/{specimen_id}", response_model=SpecimenSummary)
def document_metadata(ctx: Ctx, specimen_id: str) -> SpecimenSummary:
    spec = get_specimen(ctx, specimen_id)
    ctx.require("document:read_metadata", spec.id, spec.org_id)
    if not visible_to(ctx, ctx.principal, spec):
        raise ApiError(404, "not_found", "Resource not found")
    return _summary(ctx, spec)


@router.get("/{specimen_id}/findings", response_model=list[SecurityFinding])
def document_findings(ctx: Ctx, specimen_id: str) -> list[SecurityFinding]:
    spec = get_specimen(ctx, specimen_id)
    ctx.require("finding:read", spec.id, spec.org_id)
    return [f for f in ctx.store.findings.values() if f.specimen_id == spec.id]


@router.get("/{specimen_id}/annotations", response_model=list[Annotation])
def document_annotations(ctx: Ctx, specimen_id: str) -> list[Annotation]:
    spec = get_specimen(ctx, specimen_id)
    ctx.require("finding:read", spec.id, spec.org_id)
    return [a for a in ctx.store.annotations.values() if a.specimen_id == spec.id]
