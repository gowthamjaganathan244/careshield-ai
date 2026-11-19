"""Grounded relationship graphs.

Every node and edge is derived from a stored record. Edges carry an explicit
meaning and a ``basis``: ``recorded`` (a stored record directly links the two)
or ``inferred`` (a potential path the analyst must verify). No edge is ever
presented as proof of compromise.
"""

from __future__ import annotations

from typing import Literal

from fastapi import APIRouter
from pydantic import BaseModel

from ..models import Decision, FindingProvider, Provenance
from ..store import InMemoryStore
from .context import Ctx

router = APIRouter(prefix="/api/graph")

NodeKind = Literal[
    "s3_bucket",
    "s3_object",
    "macie_finding",
    "guardduty_finding",
    "securityhub_finding",
    "investigation",
    "principal",
    "authorisation_decision",
    "referral_grant",
    "kms_key",
]


class GraphNode(BaseModel):
    id: str
    kind: NodeKind
    label: str
    detail: str
    provenance: Provenance
    href: str | None = None


class GraphEdge(BaseModel):
    id: str
    source: str
    target: str
    meaning: str
    basis: Literal["recorded", "inferred"]


class Graph(BaseModel):
    nodes: list[GraphNode]
    edges: list[GraphEdge]
    notes: list[str]


_FINDING_KIND: dict[FindingProvider, NodeKind] = {
    FindingProvider.MACIE: "macie_finding",
    FindingProvider.GUARDDUTY: "guardduty_finding",
    FindingProvider.SECURITY_HUB: "securityhub_finding",
}


class _Builder:
    def __init__(self) -> None:
        self.nodes: dict[str, GraphNode] = {}
        self.edges: dict[str, GraphEdge] = {}

    def node(self, n: GraphNode) -> str:
        self.nodes.setdefault(n.id, n)
        return n.id

    def edge(self, source: str, target: str, meaning: str, basis: Literal["recorded", "inferred"] = "recorded") -> None:
        eid = f"{source}->{target}:{meaning}"
        self.edges.setdefault(eid, GraphEdge(id=eid, source=source, target=target, meaning=meaning, basis=basis))

    def graph(self, notes: list[str]) -> Graph:
        return Graph(nodes=list(self.nodes.values()), edges=list(self.edges.values()), notes=notes)


def build_overview(store: InMemoryStore, org_id: str, case_id: str | None = None) -> Graph:
    b = _Builder()
    cases = [i for i in store.investigations.values() if i.org_id == org_id and (case_id is None or i.id == case_id)]
    finding_ids = {f for c in cases for f in c.finding_ids}
    specimen_ids = {c.specimen_id for c in cases if c.specimen_id}

    for c in cases:
        b.node(
            GraphNode(
                id=c.id,
                kind="investigation",
                label=c.id,
                detail=c.title,
                provenance=c.provenance,
                href=f"/investigations/{c.id}",
            )
        )

    for spec_id in specimen_ids:
        spec = store.specimens[spec_id]
        bucket = b.node(
            GraphNode(
                id=f"bucket:{spec.bucket}",
                kind="s3_bucket",
                label=spec.bucket,
                detail="Private intake bucket",
                provenance=spec.provenance,
            )
        )
        obj = b.node(
            GraphNode(
                id=spec.id, kind="s3_object", label=spec.filename, detail=spec.object_key, provenance=spec.provenance
            )
        )
        b.edge(bucket, obj, "stores object")
        if spec.encryption.kms_key_ref:
            key = b.node(
                GraphNode(
                    id=f"kms:{spec.encryption.kms_key_ref}",
                    kind="kms_key",
                    label=spec.encryption.kms_key_ref,
                    detail="SSE-KMS key reference" + ("" if spec.encryption.verified else " (not live-verified)"),
                    provenance=spec.encryption.provenance,
                )
            )
            b.edge(key, obj, "encrypts (configured)")

        for grant in (g for g in store.grants.values() if g.specimen_id == spec.id):
            principal = store.users.get(grant.grantee_id)
            pid = b.node(
                GraphNode(
                    id=f"principal:{grant.grantee_id}",
                    kind="principal",
                    label=principal.display_name if principal else grant.grantee_id,
                    detail="Application principal",
                    provenance=grant.provenance,
                )
            )
            gid = b.node(
                GraphNode(
                    id=grant.id,
                    kind="referral_grant",
                    label=f"Referral grant · {grant.status.value}",
                    detail=grant.purpose,
                    provenance=grant.provenance,
                )
            )
            b.edge(pid, gid, "holds grant")
            b.edge(gid, obj, "permits read" if grant.status.value == "active" else "permitted read (withdrawn)")

        for d in (d for d in store.decisions.values() if d.resource_id == spec.id):
            pid = f"principal:{d.principal_id}"
            principal = store.users.get(d.principal_id)
            b.node(
                GraphNode(
                    id=pid,
                    kind="principal",
                    label=principal.display_name if principal else d.principal_id,
                    detail="Application principal",
                    provenance=Provenance.APPLICATION,
                )
            )
            did = b.node(
                GraphNode(
                    id=d.id,
                    kind="authorisation_decision",
                    label=f"{d.action} → {d.decision.value.upper()}",
                    detail=", ".join(d.reasons),
                    provenance=d.provenance,
                )
            )
            b.edge(pid, did, "requested")
            b.edge(did, obj, "allowed access to" if d.decision == Decision.ALLOW else "denied access to")

    for fid in finding_ids:
        f = store.findings.get(fid)
        if f is None:
            continue
        fnode = b.node(
            GraphNode(id=f.id, kind=_FINDING_KIND[f.provider], label=f.type, detail=f.title, provenance=f.provenance)
        )
        if f.investigation_id:
            b.edge(fnode, f.investigation_id, "opened investigation")
        if f.specimen_id:
            b.edge(f.specimen_id, fnode, "classified as sensitive")
        elif f.resource.type == "AWS::S3::Bucket":
            bucket = b.node(
                GraphNode(
                    id=f"bucket:{f.resource.identifier}",
                    kind="s3_bucket",
                    label=f.resource.identifier,
                    detail="Bucket referenced by finding",
                    provenance=f.provenance,
                )
            )
            b.edge(bucket, fnode, "subject of finding")

    notes = ["Edges marked 'recorded' are backed by stored records; no edge implies a confirmed compromise."]
    return b.graph(notes)


@router.get("/overview", response_model=Graph)
def overview(ctx: Ctx) -> Graph:
    ctx.require_org_action("case:read")
    return build_overview(ctx.store, ctx.principal.org_id)
