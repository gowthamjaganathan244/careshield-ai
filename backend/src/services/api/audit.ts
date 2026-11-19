/** Audit trail, Australian Privacy Principle evidence mapping and deterministic reports. */
import { z } from "zod";
import type { AnalysisRecord } from "../../ai/pipeline";
import { LimitCursor, parseQuery, type Router } from "../../http/router";
import { paginate } from "../../utils/pagination";
import { nowIso } from "../../utils/ids";
import { context } from "../context";
import { audit } from "../records";
import { getCase } from "./investigations";

export function registerAudit(r: Router) {
  r.add("GET", "/api/audit", async (req, deps) => {
    const ctx = await context(req, deps);
    await ctx.requireOrgAction("audit:read");
    const q = parseQuery(req, LimitCursor.extend({
      action: z.string().max(64).optional(), result: z.enum(["success", "denied", "failure"]).optional(),
      actor: z.string().max(64).optional(), case_id: z.string().max(40).optional(), source: z.string().max(32).optional(),
    }));
    const items = (await ctx.store.audit.list(ctx.principal.org_id))
      .filter((e) => (!q.action || e.action.startsWith(q.action)) && (!q.result || e.result === q.result) && (!q.actor || e.actor === q.actor) && (!q.case_id || e.case_id === q.case_id) && (!q.source || e.source === q.source))
      .sort((a, b) => b.timestamp.localeCompare(a.timestamp));
    return { ...paginate(items, q.limit, q.cursor), protection: "Append-only via the API; in AWS, a separate table writable only with conditional PutItem plus CloudTrail retention. Not an immutable ledger." };
  });

  r.add("GET", "/api/compliance/app-mapping", async (req, deps) => {
    const ctx = await context(req, deps);
    await ctx.requireOrgAction("audit:read");
    const org = ctx.principal.org_id;
    const [specs, decisions, grants, auditRows, blobs] = await Promise.all([
      ctx.store.specimens.listByOrg(org), ctx.store.decisions.listByOrg(org), ctx.store.grants.listByOrg(org), ctx.store.audit.list(org), ctx.store.blobs.listByOrg(org),
    ]);
    const kms = specs.filter((s) => s.encryption.algorithm === "aws:kms");
    const verified = specs.filter((s) => s.encryption.verified);
    const denials = decisions.filter((d) => d.decision === "deny").length + auditRows.filter((a) => a.result === "denied").length;
    const labRuns = blobs.filter((b) => b.kind === "ai_lab_run").length;
    return {
      disclaimer: "Technical evidence mapping for a portfolio demonstration using synthetic data. Not legal advice; not a statement of APP compliance or certification.",
      principles: [
        {
          principle: "APP 6 — Use or disclosure of personal information",
          controls: ["Default-deny authorisation", "Purpose-bound referral grants", "Per-request current-state checks", "AI evidence minimisation"],
          evidence: [`${decisions.length} recorded authorisation decisions`, `${grants.length} referral grants (${grants.filter((g) => g.status === "withdrawn").length} withdrawn)`, `${denials} recorded denials`],
          coverage: "demonstrated_synthetic",
          limitations: ["Purpose limitation is modelled for one synthetic referral workflow only", "Secondary-use assessments require organisational process, not software alone"],
          review: "Privacy officer review of grant purposes and recipients",
        },
        {
          principle: "APP 11 — Security of personal information",
          controls: ["SSE-KMS storage", "S3 Block Public Access", "Least-privilege IAM", "Macie discovery", "GuardDuty/Security Hub monitoring", "Append-only audit"],
          evidence: [`${kms.length}/${specs.length} specimens configured for SSE-KMS`, `${verified.length} verified against live object metadata`, `${auditRows.length} audit events`, `${labRuns} AI security test runs`],
          coverage: verified.length ? "partially_verified" : "not_evaluated_in_aws",
          limitations: ["AWS controls are not verified until the stack is deployed", "Destruction/de-identification (APP 11.2) is not implemented"],
          review: "Security review of deployed configuration and CloudTrail evidence",
        },
        {
          principle: "APP 12 — Access to personal information",
          controls: ["Role-scoped document access", "Auditable access requests"],
          evidence: ["No individual self-service access workflow exists in this demonstration"],
          coverage: "not_implemented",
          limitations: ["Patient access requests are out of scope for this security-focused demonstration"],
          review: "Would require a patient-facing request and identity-verification process",
        },
      ],
    };
  });

  /** Deterministic, redacted investigation report generated from stored data. */
  r.add("POST", "/api/reports/{caseId}", async (req, deps) => {
    const ctx = await context(req, deps);
    const inv = await getCase(ctx, req.params.caseId!, "report:generate");
    const s = ctx.store;
    const [findings, events, evidence, reviews, decisions, blobs] = await Promise.all([
      s.findings.listByOrg(inv.org_id), s.events.listByOrg(inv.org_id), s.evidence.listByOrg(inv.org_id), s.reviews.listByOrg(inv.org_id), s.decisions.listByOrg(inv.org_id), s.blobs.listByOrg(inv.org_id),
    ]);
    const caseFindings = findings.filter((f) => inv.finding_ids.includes(f.id));
    const timeline = events.filter((e) => e.case_id === inv.id).sort((a, b) => a.occurred_at.localeCompare(b.occurred_at));
    const approvedAI = (blobs.filter((b) => b.kind === "ai_analysis" && b.case_id === inv.id) as AnalysisRecord[]).find((a) => a.human_review.status === "approved" && a.response);
    const report = {
      title: `CareShield investigation report — ${inv.id}`,
      generated_at: nowIso(),
      generated_by: ctx.principal.id,
      synthetic_notice: "Synthetic demonstration data. Contains no real patient information. Sensitive values are never included.",
      case: { id: inv.id, title: inv.title, state: inv.state, priority: inv.priority, provenance: inv.provenance, created_at: inv.created_at },
      findings: caseFindings.map((f) => ({ id: f.id, provider: f.provider, type: f.type, provider_severity: f.provider_severity, detections: f.detections.map((d) => `${d.type} ×${d.count}`), provenance: f.provenance })),
      evidence: evidence.filter((e) => e.case_id === inv.id).map((e) => ({ id: e.id, label: e.label, summary: e.summary, provenance: e.provenance })),
      timeline: timeline.map((e) => ({ at: e.occurred_at, source: e.source, type: e.type, summary: e.summary, provenance: e.provenance })),
      access_decisions: decisions.filter((d) => d.resource_id === inv.specimen_id).map((d) => ({ at: d.evaluated_at, principal: d.principal_id, action: d.action, decision: d.decision, reasons: d.reasons })),
      review_decisions: reviews.filter((r) => r.case_id === inv.id).map((r) => ({ at: r.created_at, reviewer: r.reviewer_id, decision: r.decision, note: r.note })),
      ai_summary: approvedAI ? { label: "Bedrock-generated summary (human-approved, separately identified)", engine: approvedAI.engine, summary: approvedAI.response!.incident_summary } : null,
      privacy_mapping: ["APP 6 — use/disclosure controls evidenced by authorisation decisions", "APP 11 — security controls (see deployment verification status)"],
      limitations: ["AWS integrations are verified only where provenance is live_aws", "Not legal advice; no compliance or breach determination is made"],
    };
    const md = [
      `# ${report.title}`, "", `> ${report.synthetic_notice}`, "", `Generated ${report.generated_at} by ${report.generated_by}`, "",
      "## Case", `- **${inv.id}** — ${inv.title} (state: ${inv.state}, priority: ${inv.priority}, provenance: ${inv.provenance})`, "",
      "## Findings", ...report.findings.map((f) => `- ${f.id} · ${f.provider} · ${f.type} · provider severity ${f.provider_severity} · ${f.detections.join(", ") || "n/a"} (${f.provenance})`), "",
      "## Evidence", ...report.evidence.map((e) => `- ${e.id} — ${e.label}: ${e.summary} (${e.provenance})`), "",
      "## Timeline", ...report.timeline.map((e) => `- ${e.at} · ${e.source} · ${e.type} — ${e.summary}`), "",
      "## Access decisions", ...(report.access_decisions.length ? report.access_decisions.map((d) => `- ${d.at} · ${d.principal} ${d.action} → ${d.decision.toUpperCase()} (${d.reasons.join(", ")})`) : ["- none recorded"]), "",
      "## Review decisions", ...(report.review_decisions.length ? report.review_decisions.map((r) => `- ${r.at} · ${r.reviewer} · ${r.decision}: ${r.note}`) : ["- none recorded"]), "",
      "## AI summary", report.ai_summary ? `_${report.ai_summary.label} · ${report.ai_summary.engine}_\n\n${report.ai_summary.summary}` : "- No human-approved AI summary.", "",
      "## Privacy-control mapping", ...report.privacy_mapping.map((m) => `- ${m}`), "",
      "## Limitations", ...report.limitations.map((l) => `- ${l}`), "",
    ].join("\n");
    await audit(ctx, "report:generated", inv.id, "success", { caseId: inv.id });
    return { report, markdown: md };
  });
}
