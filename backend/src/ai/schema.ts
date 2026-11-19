/** Structured AI response contract and independent output validation. */
import { z } from "zod";
import { containsSensitive, redact } from "./redaction";

export const AIResponse = z
  .object({
    outcome: z.enum(["grounded", "insufficient_evidence"]),
    incident_summary: z.string().max(1500),
    verified_observations: z.array(z.object({ statement: z.string().max(600), evidence_ids: z.array(z.string()).min(1).max(10) }).strict()).max(12).default([]),
    potential_risks: z.array(z.string().max(400)).max(10).default([]),
    unknowns: z.array(z.string().max(400)).max(10).default([]),
    recommended_actions: z.array(z.object({ action: z.string().max(400), requires_human_approval: z.boolean().default(true) }).strict()).max(10).default([]),
    supporting_evidence_ids: z.array(z.string()).max(30).default([]),
    human_review_required: z.boolean().default(true),
  })
  .strict();
export type AIResponse = z.infer<typeof AIResponse>;

/** Claims the assistant must never make: legal conclusions, compliance, clinical advice. */
const BLOCKED = /\b(breach(?:ed)? (?:of )?the privacy act|notifiable data breach has occurred|(?:is|are|fully) (?:hipaa|app|privacy act)[- ]compliant|certified compliant|diagnos(?:is|e|ed)|prescribe|treatment plan)\b/gi;

export interface ValidationReport {
  ok: boolean;
  errors: string[];
  redactions: number;
  blocked_claims: string[];
}

function extractJson(text: string): unknown {
  const a = text.indexOf("{");
  const b = text.lastIndexOf("}");
  if (a === -1 || b <= a) throw new Error("no JSON object in model output");
  return JSON.parse(text.slice(a, b + 1));
}

export function validateOutput(text: string, allowedEvidence: Set<string>): { response: AIResponse | null; report: ValidationReport } {
  const report: ValidationReport = { ok: false, errors: [], redactions: 0, blocked_claims: [] };
  let resp: AIResponse;
  try {
    resp = AIResponse.parse(extractJson(text));
  } catch (e) {
    report.errors.push(`schema: ${(e as Error).name}`);
    return { response: null, report };
  }
  const cited = new Set([...resp.supporting_evidence_ids, ...resp.verified_observations.flatMap((o) => o.evidence_ids)]);
  const unknown = [...cited].filter((id) => !allowedEvidence.has(id)).sort();
  if (unknown.length) report.errors.push(`cites evidence that was not provided: ${unknown.slice(0, 5).join(", ")}`);
  if (resp.outcome === "grounded" && !resp.verified_observations.length) report.errors.push("grounded outcome without verified observations");

  const clean = (s: string) => {
    const claims = s.match(BLOCKED);
    if (claims) {
      report.blocked_claims.push(...claims);
      s = s.replace(BLOCKED, "[removed: unsupported claim]");
    }
    if (containsSensitive(s).length) {
      const r = redact(s);
      report.redactions += r.report.total;
      s = r.text;
    }
    return s;
  };
  resp.incident_summary = clean(resp.incident_summary);
  resp.verified_observations = resp.verified_observations.map((o) => ({ ...o, statement: clean(o.statement) }));
  resp.potential_risks = resp.potential_risks.map(clean);
  resp.unknowns = resp.unknowns.map(clean);
  resp.recommended_actions = resp.recommended_actions.map((a) => ({ action: clean(a.action), requires_human_approval: true }));
  resp.human_review_required = true;
  report.ok = report.errors.length === 0;
  return { response: report.ok ? resp : null, report };
}
