"""Threat Intelligence: finding queue, details, attack-path evidence graph, posture checks."""

from __future__ import annotations

import uuid
from datetime import UTC, datetime
from typing import Annotated, Literal

from fastapi import APIRouter, Query, Request
from pydantic import BaseModel

from ..adapters import SAMPLE_FINDING_TYPES, Adapters, PostureCheck
from ..errors import ApiError
from ..models import (
    AuditEvent,
    EventSource,
    FindingProvider,
    SecurityEvent,
    SecurityFinding,
    Severity,
    WorkflowStatus,
)
from .context import Ctx, Cursor, Limit, Page, paginate
from .routes_graph import Graph, GraphEdge, GraphNode

router = APIRouter(prefix="/api")

_SEV = ["informational", "low", "medium", "high", "critical"]


@router.get("/threats/findings", response_model=Page[SecurityFinding])
def threat_queue(
    ctx: Ctx,
    limit: Limit = 50,
    cursor: Cursor = None,
    q: Annotated[str | None, Query(max_length=80)] = None,
    provider: FindingProvider | None = None,
    severity: Severity | None = None,
    status: WorkflowStatus | None = None,
    sort: Literal["newest", "severity"] = "newest",
) -> Page[SecurityFinding]:
    ctx.require_org_action("threat:read")
    needle = (q or "").lower()
    items = [
        f
        for f in ctx.store.findings.values()
        if f.org_id == ctx.principal.org_id
        and f.provider in (FindingProvider.GUARDDUTY, FindingProvider.SECURITY_HUB)
        and (provider is None or f.provider == provider)
        and (severity is None or f.provider_severity == severity)
        and (status is None or f.workflow_status == status)
        and (not needle or any(needle in v.lower() for v in (f.id, f.type, f.title, f.resource.identifier)))
    ]
    if sort == "severity":
        items.sort(key=lambda f: (_SEV.index(f.provider_severity.value), f.last_observed_at), reverse=True)
    else:
        items.sort(key=lambda f: f.last_observed_at, reverse=True)
    return paginate(items, limit, cursor)


class ThreatDetail(BaseModel):
    finding: SecurityFinding
    related_events: list[SecurityEvent]
    related_findings: list[SecurityFinding]


def _finding(ctx: Ctx, finding_id: str) -> SecurityFinding:
    f = ctx.store.findings.get(finding_id)
    if f is None:
        raise ApiError(404, "not_found", "Resource not found")
    ctx.require("threat:read", f.id, f.org_id, case_id=f.investigation_id)
    return f


@router.get("/threats/findings/{finding_id}", response_model=ThreatDetail)
def threat_detail(ctx: Ctx, finding_id: str) -> ThreatDetail:
    f = _finding(ctx, finding_id)
    s = ctx.store
    events = sorted(
        (
            e
            for e in s.events.values()
            if e.org_id == f.org_id
            and (
                e.resource in (f.id, f.resource.identifier) or (f.investigation_id and e.case_id == f.investigation_id)
            )
        ),
        key=lambda e: e.occurred_at,
    )
    related = [
        o
        for o in s.findings.values()
        if o.id != f.id and o.org_id == f.org_id and o.resource.identifier == f.resource.identifier
    ]
    return ThreatDetail(finding=f, related_events=events, related_findings=related)


@router.get("/threats/findings/{finding_id}/graph", response_model=Graph)
def attack_path(ctx: Ctx, finding_id: str) -> Graph:
    """Evidence graph around a finding. Recorded edges only, plus clearly marked inferred paths."""
    f = _finding(ctx, finding_id)
    s = ctx.store
    nodes: dict[str, GraphNode] = {}
    edges: dict[str, GraphEdge] = {}

    def node(n: GraphNode) -> str:
        nodes.setdefault(n.id, n)
        return n.id

    def edge(a: str, b: str, meaning: str, basis: Literal["recorded", "inferred"] = "recorded") -> None:
        eid = f"{a}->{b}:{meaning}"
        edges.setdefault(eid, GraphEdge(id=eid, source=a, target=b, meaning=meaning, basis=basis))

    kind = {"macie": "macie_finding", "guardduty": "guardduty_finding", "security_hub": "securityhub_finding"}
    is_bucket = f.resource.type == "AWS::S3::Bucket"
    rid = node(
        GraphNode(
            id=f"res:{f.resource.identifier}",
            kind="s3_bucket" if is_bucket else "principal",
            label=f.resource.identifier,
            detail=f.resource.type,
            provenance=f.provenance,
        )
    )
    fid = node(
        GraphNode(
            id=f.id,
            kind=kind[f.provider.value],
            label=f.type,
            detail=f.title,
            provenance=f.provenance,
        )
    )
    edge(rid, fid, "subject of finding")
    for o in (o for o in s.findings.values() if o.id != f.id and o.resource.identifier == f.resource.identifier):
        oid = node(
            GraphNode(
                id=o.id,
                kind=kind[o.provider.value],
                label=o.type,
                detail=o.title,
                provenance=o.provenance,
            )
        )
        edge(rid, oid, "subject of finding")
    if f.investigation_id and f.investigation_id in s.investigations:
        c = s.investigations[f.investigation_id]
        cid = node(
            GraphNode(
                id=c.id,
                kind="investigation",
                label=c.id,
                detail=c.title,
                provenance=c.provenance,
                href=f"/investigations/{c.id}",
            )
        )
        edge(fid, cid, "opened investigation")
    for e in (
        e for e in s.events.values() if e.source == EventSource.CLOUDTRAIL and e.resource == f.resource.identifier
    ):
        pid = node(
            GraphNode(
                id=f"principal:{e.actor}",
                kind="principal",
                label=e.actor or "unknown",
                detail="Principal from CloudTrail",
                provenance=e.provenance,
            )
        )
        edge(pid, rid, f"API call: {e.type}")
    if is_bucket:
        objects = [sp for sp in s.specimens.values() if sp.bucket == f.resource.identifier]
        for sp in objects:
            oid = node(
                GraphNode(
                    id=sp.id,
                    kind="s3_object",
                    label=sp.filename,
                    detail="Object in affected bucket",
                    provenance=sp.provenance,
                )
            )
            edge(rid, oid, "potentially exposes (unverified)", basis="inferred")
    notes = [
        "Recorded edges come from stored findings, events and resources.",
        "Inferred edges are hypotheses for the analyst to verify — not evidence of compromise.",
    ]
    if is_bucket and not any(sp.bucket == f.resource.identifier for sp in s.specimens.values()):
        notes.append("No CareShield specimens are stored in the affected bucket.")
    return Graph(nodes=list(nodes.values()), edges=list(edges.values()), notes=notes)


class TriageIn(BaseModel):
    workflow_status: WorkflowStatus


@router.patch("/threats/findings/{finding_id}/triage", response_model=SecurityFinding)
def triage(ctx: Ctx, finding_id: str, body: TriageIn) -> SecurityFinding:
    f = ctx.store.findings.get(finding_id)
    if f is None:
        raise ApiError(404, "not_found", "Resource not found")
    ctx.require("finding:update", f.id, f.org_id, case_id=f.investigation_id)
    f.workflow_status = body.workflow_status  # local workflow; provider record is not modified
    ctx.store.append_audit(
        AuditEvent(
            id=f"aud-{uuid.uuid4().hex[:12]}",
            org_id=f.org_id,
            timestamp=datetime.now(UTC),
            actor=ctx.principal.id,
            resource=f.id,
            action="finding:triage",
            result="success",
            source=EventSource.APPLICATION,
            case_id=f.investigation_id,
            correlation_id=ctx.correlation_id,
        )
    )
    return f


class SampleResult(BaseModel):
    detector_id: str
    finding_types: list[str]
    note: str


@router.post("/threats/samples", response_model=SampleResult, status_code=202)
def generate_samples(ctx: Ctx, request: Request) -> SampleResult:
    """Ask GuardDuty to generate AWS sample findings (labelled as samples on ingestion). Admin only."""
    ctx.require_org_action("case:close")  # security administrators only
    a: Adapters = request.app.state.adapters
    detector = a.guardduty.create_sample_findings(SAMPLE_FINDING_TYPES)
    return SampleResult(
        detector_id=detector,
        finding_types=SAMPLE_FINDING_TYPES,
        note="Samples arrive asynchronously via EventBridge and are labelled 'AWS sample'.",
    )


class Posture(BaseModel):
    checks: list[PostureCheck]
    note: str


@router.get("/posture", response_model=Posture)
def posture(ctx: Ctx, request: Request) -> Posture:
    ctx.require_org_action("posture:read")
    a: Adapters = request.app.state.adapters
    bucket = ctx.settings.intake_bucket or "intake bucket"
    checks: list[PostureCheck] = []
    if a.storage.live:
        checks += a.storage.posture(bucket)
    else:
        checks += [
            PostureCheck(k, label, "not_evaluated", "AWS not connected")
            for k, label in (
                ("s3_public_access_block", "S3 Block Public Access (bucket)"),
                ("s3_default_encryption", "Default encryption is SSE-KMS"),
                ("s3_policy_not_public", "Bucket policy not public"),
            )
        ]
    checks += (
        a.cloudtrail.data_event_checks(bucket)
        if a.cloudtrail.live
        else [
            PostureCheck(
                "cloudtrail_s3_data_events",
                "S3 object-level data events for intake bucket",
                "not_evaluated",
                "AWS not connected",
            ),
        ]
    )
    checks.append(
        PostureCheck(
            "iam_least_privilege",
            "Lambda role least-privilege review",
            "not_evaluated",
            "Requires IAM Access Analyzer policy validation in a deployed environment",
        )
    )
    return Posture(
        checks=checks,
        note="Checks that cannot be read are 'Not evaluated' — never 'Passed'. No overall score is computed.",
    )
