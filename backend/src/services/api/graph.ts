/**
 * Grounded relationship graphs. Every node and edge derives from a stored record;
 * edges carry an explicit meaning and basis ("recorded" or "inferred").
 * No edge is ever presented as proof of compromise.
 */
import type { FindingProvider, Provenance } from "../../models";
import type { Store } from "../../data/store";
import type { Router } from "../../http/router";
import { context } from "../context";

export type NodeKind =
  | "s3_bucket" | "s3_object" | "macie_finding" | "guardduty_finding" | "securityhub_finding"
  | "investigation" | "principal" | "authorisation_decision" | "referral_grant" | "kms_key" | "fhir_resource";

export interface GraphNode {
  id: string;
  kind: NodeKind;
  label: string;
  detail: string;
  provenance: Provenance;
  href: string | null;
}
export interface GraphEdge {
  id: string;
  source: string;
  target: string;
  meaning: string;
  basis: "recorded" | "inferred";
}
export interface Graph {
  nodes: GraphNode[];
  edges: GraphEdge[];
  notes: string[];
}

export const FINDING_KIND: Record<FindingProvider, NodeKind> = {
  macie: "macie_finding",
  guardduty: "guardduty_finding",
  security_hub: "securityhub_finding",
};

export class GraphBuilder {
  private readonly nodes = new Map<string, GraphNode>();
  private readonly edges = new Map<string, GraphEdge>();
  node(n: Omit<GraphNode, "href"> & { href?: string | null }): string {
    if (!this.nodes.has(n.id)) this.nodes.set(n.id, { href: null, ...n });
    return n.id;
  }
  edge(source: string, target: string, meaning: string, basis: GraphEdge["basis"] = "recorded") {
    const id = `${source}->${target}:${meaning}`;
    if (!this.edges.has(id)) this.edges.set(id, { id, source, target, meaning, basis });
  }
  build(notes: string[]): Graph {
    return { nodes: [...this.nodes.values()], edges: [...this.edges.values()], notes };
  }
}

export async function buildOverview(store: Store, orgId: string, caseId?: string): Promise<Graph> {
  const b = new GraphBuilder();
  const [cases, specimens, grants, decisions, findings, users] = await Promise.all([
    store.investigations.listByOrg(orgId),
    store.specimens.listByOrg(orgId),
    store.grants.listByOrg(orgId),
    store.decisions.listByOrg(orgId),
    store.findings.listByOrg(orgId),
    store.users.listByOrg(orgId),
  ]);
  const name = (id: string) => users.find((u) => u.id === id)?.display_name ?? id;
  const scoped = cases.filter((c) => !caseId || c.id === caseId);
  const findingIds = new Set(scoped.flatMap((c) => c.finding_ids));
  const specimenIds = new Set(scoped.map((c) => c.specimen_id).filter((x): x is string => Boolean(x)));

  for (const c of scoped) b.node({ id: c.id, kind: "investigation", label: c.id, detail: c.title, provenance: c.provenance, href: `/investigations/${c.id}` });

  for (const spec of specimens.filter((s) => specimenIds.has(s.id))) {
    const bucket = b.node({ id: `bucket:${spec.bucket}`, kind: "s3_bucket", label: spec.bucket, detail: "Private intake bucket", provenance: spec.provenance });
    const obj = b.node({ id: spec.id, kind: "s3_object", label: spec.filename, detail: spec.object_key, provenance: spec.provenance });
    b.edge(bucket, obj, "stores object");
    if (spec.encryption.kms_key_ref) {
      const key = b.node({
        id: `kms:${spec.encryption.kms_key_ref}`, kind: "kms_key", label: spec.encryption.kms_key_ref,
        detail: `SSE-KMS key reference${spec.encryption.verified ? "" : " (not live-verified)"}`, provenance: spec.encryption.provenance,
      });
      b.edge(key, obj, "encrypts (configured)");
    }
    for (const g of grants.filter((g) => g.specimen_id === spec.id)) {
      const pid = b.node({ id: `principal:${g.grantee_id}`, kind: "principal", label: name(g.grantee_id), detail: "Application principal", provenance: g.provenance });
      const gid = b.node({ id: g.id, kind: "referral_grant", label: `Referral grant · ${g.status}`, detail: g.purpose, provenance: g.provenance });
      b.edge(pid, gid, "holds grant");
      b.edge(gid, obj, g.status === "active" ? "permits read" : "permitted read (withdrawn)");
    }
    for (const d of decisions.filter((d) => d.resource_id === spec.id)) {
      const pid = b.node({ id: `principal:${d.principal_id}`, kind: "principal", label: name(d.principal_id), detail: "Application principal", provenance: "application" });
      const did = b.node({ id: d.id, kind: "authorisation_decision", label: `${d.action} → ${d.decision.toUpperCase()}`, detail: d.reasons.join(", "), provenance: d.provenance });
      b.edge(pid, did, "requested");
      b.edge(did, obj, d.decision === "allow" ? "allowed access to" : "denied access to");
    }
  }

  for (const f of findings.filter((f) => findingIds.has(f.id))) {
    const fid = b.node({ id: f.id, kind: FINDING_KIND[f.provider], label: f.type, detail: f.title, provenance: f.provenance });
    if (f.investigation_id) b.edge(fid, f.investigation_id, "opened investigation");
    if (f.specimen_id) b.edge(f.specimen_id, fid, "classified as sensitive");
    else if (f.resource.type === "AWS::S3::Bucket") {
      const bucket = b.node({ id: `bucket:${f.resource.identifier}`, kind: "s3_bucket", label: f.resource.identifier, detail: "Bucket referenced by finding", provenance: f.provenance });
      b.edge(bucket, fid, "subject of finding");
    }
  }
  return b.build(["Edges marked 'recorded' are backed by stored records; no edge implies a confirmed compromise."]);
}

export function registerGraph(r: Router) {
  r.add("GET", "/api/graph/overview", async (req, deps) => {
    const ctx = await context(req, deps);
    await ctx.requireOrgAction("case:read");
    return buildOverview(ctx.store, ctx.principal.org_id);
  });
}
