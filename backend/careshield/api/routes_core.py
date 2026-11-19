"""Health, identity and environment status."""

from __future__ import annotations

from typing import Literal

from fastapi import APIRouter
from pydantic import BaseModel

from ..models import Role
from .context import Ctx

router = APIRouter(prefix="/api")

IntegrationStatus = Literal["connected", "not_configured", "synthetic_fixture", "error"]


class Integration(BaseModel):
    key: str
    name: str
    status: IntegrationStatus
    detail: str


class EnvironmentStatus(BaseModel):
    organisation: str
    environment: str
    region: str
    data_mode: Literal["synthetic", "aws"]
    auth_mode: Literal["demo", "cognito"]
    synthetic: bool
    data_freshness: str | None
    integrations: list[Integration]


class Me(BaseModel):
    id: str
    org_id: str
    display_name: str
    roles: list[Role]
    mfa: bool
    auth_method: str


@router.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@router.get("/me", response_model=Me)
def me(ctx: Ctx) -> Me:
    p = ctx.principal
    return Me(
        id=p.id,
        org_id=p.org_id,
        display_name=p.display_name,
        roles=sorted(p.roles),
        mfa=p.mfa,
        auth_method=p.auth_method,
    )


_SERVICES = [
    ("s3", "Amazon S3 (private intake)"),
    ("kms", "AWS KMS"),
    ("macie", "Amazon Macie"),
    ("guardduty", "Amazon GuardDuty"),
    ("securityhub", "AWS Security Hub CSPM"),
    ("cloudtrail", "AWS CloudTrail data events"),
    ("bedrock", "Amazon Bedrock"),
    ("cognito", "Amazon Cognito"),
    ("verifiedpermissions", "Amazon Verified Permissions"),
]


@router.get("/environment", response_model=EnvironmentStatus)
def environment(ctx: Ctx) -> EnvironmentStatus:
    ctx.require_org_action("environment:read")
    s = ctx.settings
    org = ctx.store.organisations[ctx.principal.org_id]
    if s.data_mode == "synthetic":
        integrations = [
            Integration(
                key=k,
                name=n,
                status="synthetic_fixture",
                detail="Not connected — local synthetic fixtures. Not evaluated.",
            )
            for k, n in _SERVICES
        ]
    else:
        # In AWS mode each adapter reports its own verified status (wired per phase).
        integrations = [
            Integration(key=k, name=n, status="not_configured", detail="Not yet verified") for k, n in _SERVICES
        ]
    latest = max(
        (e.ingested_at or e.occurred_at for e in ctx.store.events.values() if e.org_id == ctx.principal.org_id),
        default=None,
    )
    return EnvironmentStatus(
        organisation=org.name,
        environment=s.environment,
        region=s.region,
        data_mode=s.data_mode,
        auth_mode=s.auth_mode,
        synthetic=s.data_mode == "synthetic",
        data_freshness=latest.isoformat() if latest else None,
        integrations=integrations,
    )
