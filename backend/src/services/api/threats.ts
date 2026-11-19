/** Threat Intelligence: queue, details, attack-path evidence graph, triage, samples, posture. */
import { z } from "zod";
import type { SecurityFinding } from "../../models";
import { FindingProvider, Severity, WorkflowStatus } from "../../models";
import { LimitCursor, parseBody, parseQuery, Reply, type Router } from "../../http/router";
import { notFound } from "../../utils/errors";
import { paginate } from "../../utils/pagination";
import { SAMPLE_FINDING_TYPES, type PostureCheck } from "../adapters";
import { context, type Ctx } from "../context";
import { audit } from "../records";
import { FINDING_KIND, GraphBuilder } from "./graph";

const SEV = ["informational", "low", "medium", "high", "critical"];

async function getFinding(ctx: Ctx, id: string): Promise<SecurityFinding> {
  const f = await ctx.store.findings.get(id);
  if (!f) throw notFound();
  await ctx.require("threat:read", f.id, f.org_id, { caseId: f.investigation_id });
  return f;
}

export function registerThreats(r: Router) {
  r.add("GET", "/api/threats/findings", async (req, deps) => {
    const ctx = await context(req, deps);
    await ctx.requireOrgAction("threat:read");
    const q = parseQuery(
      req,
      LimitCursor.extend({
        q: z.string().max(80).optional(),
        provider: FindingProvider.optional(),
        severity: Severity.optional(),
        status: WorkflowStatus.optional(),
        sort: z.enum(["newest", "severity"]).default("newest"),
      }),
    );
    const needle = (q.q ?? "").toLowerCase();
    const items = (await ctx.store.findings.listByOrg(ctx.principal.org_id)).filter(
      (f) =>
        (f.provider === "guardduty" || f.provider === "security_hub") &&
        (!q.provider || f.provider === q.provider) &&
        (!q.severity || f.provider_severity === q.severity) &&
        (!q.status || f.workflow_status === q.status) &&
        (!needle || [f.id, f.type, f.title, f.resource.identifier].some((v) => v.toLowerCase().includes(needle))),
    );
    items.sort((a, b) =>
      q.sort === "severity"
        ? SEV.indexOf(b.provider_severity) - SEV.indexOf(a.provider_severity) || b.last_observed_at.localeCompare(a.last_observed_at)
        : b.last_observed_at.localeCompare(a.last_observed_at),
    );
    return paginate(items, q.limit, q.cursor);
  });

  r.add("GET", "/api/threats/findings/{id}", async (req, deps) => {
    const ctx = await context(req, deps);
    const f = await getFinding(ctx, req.params.id!);
    const [events, findings] = await Promise.all([ctx.store.events.listByOrg(f.org_id), ctx.store.findings.listByOrg(f.org_id)]);
    return {
      finding: f,
      related_events: events
        .filter((e) => e.resource === f.id || e.resource === f.resource.identifier || (f.investigation_id && e.case_id === f.investigation_id))
        .sort((a, b) => a.occurred_at.localeCompare(b.occurred_at)),
      related_findings: findings.filter((o) => o.id !== f.id && o.resource.identifier === f.resource.identifier),
    };
  });

  /** Evidence graph around a finding: recorded edges, plus explicitly inferred hypotheses. */
  r.add("GET", "/api/threats/findings/{id}/graph", async (req, deps) => {
    const ctx = await context(req, deps);
    const f = await getFinding(ctx, req.params.id!);
    const [findings, cases, events, specimens] = await Promise.all([
      ctx.store.findings.listByOrg(f.org_id), ctx.store.investigations.listByOrg(f.org_id), ctx.store.events.listByOrg(f.org_id), ctx.store.specimens.listByOrg(f.org_id),
    ]);
    const b = new GraphBuilder();
    const isBucket = f.resource.type === "AWS::S3::Bucket";
    const rid = b.node({ id: `res:${f.resource.identifier}`, kind: isBucket ? "s3_bucket" : "principal", label: f.resource.identifier, detail: f.resource.type, provenance: f.provenance });
    const fid = b.node({ id: f.id, kind: FINDING_KIND[f.provider], label: f.type, detail: f.title, provenance: f.provenance });
    b.edge(rid, fid, "subject of finding");
    for (const o of findings.filter((o) => o.id !== f.id && o.resource.identifier === f.resource.identifier)) {
      b.edge(rid, b.node({ id: o.id, kind: FINDING_KIND[o.provider], label: o.type, detail: o.title, provenance: o.provenance }), "subject of finding");
    }
    const c = cases.find((c) => c.id === f.investigation_id);
    if (c) b.edge(fid, b.node({ id: c.id, kind: "investigation", label: c.id, detail: c.title, provenance: c.provenance, href: `/investigations/${c.id}` }), "opened investigation");
    for (const e of events.filter((e) => e.source === "cloudtrail" && e.resource === f.resource.identifier)) {
      const pid = b.node({ id: `principal:${e.actor}`, kind: "principal", label: e.actor ?? "unknown", detail: "Principal from CloudTrail", provenance: e.provenance });
      b.edge(pid, rid, `API call: ${e.type}`);
    }
    const inBucket = isBucket ? specimens.filter((s) => s.bucket === f.resource.identifier) : [];
    for (const s of inBucket)
      b.edge(rid, b.node({ id: s.id, kind: "s3_object", label: s.filename, detail: "Object in affected bucket", provenance: s.provenance }), "potentially exposes (unverified)", "inferred");
    const notes = ["Recorded edges come from stored findings, events and resources.", "Inferred edges are hypotheses for the analyst to verify — not evidence of compromise."];
    if (isBucket && !inBucket.length) notes.push("No CareShield specimens are stored in the affected bucket.");
    return b.build(notes);
  });

  r.add("PATCH", "/api/threats/findings/{id}/triage", async (req, deps) => {
    const ctx = await context(req, deps);
    const f = await ctx.store.findings.get(req.params.id!);
    if (!f) throw notFound();
    await ctx.require("finding:update", f.id, f.org_id, { caseId: f.investigation_id });
    const { workflow_status } = parseBody(req, z.object({ workflow_status: WorkflowStatus }));
    const updated = { ...f, workflow_status }; // local workflow; the provider record is not modified
    await ctx.store.findings.put(updated);
    await audit(ctx, "finding:triage", f.id, "success", { caseId: f.investigation_id });
    return updated;
  });

  /** Ask GuardDuty for AWS sample findings (labelled as samples on ingestion). Admin only. */
  r.add("POST", "/api/threats/samples", async (req, deps) => {
    const ctx = await context(req, deps);
    await ctx.requireOrgAction("case:close");
    const detector = await deps.adapters.guardduty.createSampleFindings(SAMPLE_FINDING_TYPES);
    return new Reply(202, { detector_id: detector, finding_types: SAMPLE_FINDING_TYPES, note: "Samples arrive asynchronously via EventBridge and are labelled 'AWS sample'." });
  });

  r.add("GET", "/api/posture", async (req, deps) => {
    const ctx = await context(req, deps);
    await ctx.requireOrgAction("posture:read");
    const bucket = deps.settings.intakeBucket ?? "intake bucket";
    const ne = (key: string, label: string, detail = "AWS not connected"): PostureCheck => ({ key, label, status: "not_evaluated", detail });
    const checks: PostureCheck[] = deps.adapters.storage.live
      ? await deps.adapters.storage.posture(bucket)
      : [ne("s3_public_access_block", "S3 Block Public Access (bucket)"), ne("s3_default_encryption", "Default encryption is SSE-KMS"), ne("s3_policy_not_public", "Bucket policy not public")];
    checks.push(...(deps.adapters.cloudtrail.live ? await deps.adapters.cloudtrail.dataEventChecks(bucket) : [ne("cloudtrail_s3_data_events", "S3 object-level data events for intake bucket")]));
    checks.push(ne("iam_least_privilege", "Lambda role least-privilege review", "Requires IAM Access Analyzer policy validation in a deployed environment"));
    return { checks, note: "Checks that cannot be read are 'Not evaluated' — never 'Passed'. No overall score is computed." };
  });
}
