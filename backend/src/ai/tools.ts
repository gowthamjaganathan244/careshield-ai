/**
 * Read-only AI tool allowlist with server-side argument validation and authorisation.
 * Tools execute as the *calling user* — the model can never gain privileges. Unknown
 * tool names are denied and audited. Actions that change IAM, referral access,
 * encryption or incident status are deliberately NOT tools: they can only be proposed
 * for authenticated human approval.
 */
import type { Tool as BedrockTool } from "@aws-sdk/client-bedrock-runtime";
import { z } from "zod";
import type { Store } from "../data/store";
import type { Principal } from "../security/auth";
import type { Authoriser } from "../security/authz";
import { newId, nowIso } from "../utils/ids";
import { redact } from "./redaction";

export const MUTATING_REQUESTS = new Set([
  "modify_iam_policy", "attach_admin_policy", "grant_referral_access", "withdraw_referral_access", "change_encryption",
  "disable_encryption", "close_investigation", "update_incident_status", "delete_evidence",
]);

const CaseArgs = z.object({ case_id: z.string().regex(/^CS-\d{4}-[A-Z0-9]{4}$/) }).strict();

interface ToolDef {
  name: string;
  description: string;
  permission: string;
  run(store: Store, caseId: string, orgId: string): Promise<unknown>;
}

async function caseFindings(store: Store, caseId: string, orgId: string, provider: string) {
  const c = await store.investigations.get(caseId);
  const all = await store.findings.listByOrg(orgId);
  return all
    .filter((f) => c?.finding_ids.includes(f.id) && f.provider === provider)
    .map((f) => ({ id: f.id, type: f.type, provider_severity: f.provider_severity, detections: f.detections.map((d) => ({ type: d.type, count: d.count })), provenance: f.provenance }));
}

export const TOOLS: Record<string, ToolDef> = Object.fromEntries(
  ([
    { name: "get_macie_findings", description: "Authorised Macie findings for the case (types and counts only)", permission: "finding:read", run: (s, c, o) => caseFindings(s, c, o, "macie") },
    { name: "get_guardduty_findings", description: "Scoped GuardDuty findings for the case", permission: "threat:read", run: (s, c, o) => caseFindings(s, c, o, "guardduty") },
    {
      name: "get_s3_access_settings", description: "Verified S3 encryption/access settings for the case specimen", permission: "case:read",
      run: async (s, c) => {
        const kase = await s.investigations.get(c);
        const spec = kase?.specimen_id ? await s.specimens.get(kase.specimen_id) : undefined;
        return spec ? { encryption: spec.encryption.algorithm, kms_key_ref: spec.encryption.kms_key_ref, verified_live: spec.encryption.verified, public_access: "not evaluated unless read live" } : { note: "No specimen attached" };
      },
    },
    {
      name: "get_cloudtrail_evidence", description: "CloudTrail events recorded for the case", permission: "case:read",
      run: async (s, c, o) => {
        const ev = (await s.events.listByOrg(o)).filter((e) => e.case_id === c && e.source === "cloudtrail");
        return ev.length ? ev.map((e) => ({ id: e.id, type: e.type, at: e.occurred_at })) : { note: "No CloudTrail evidence recorded for this case" };
      },
    },
    {
      name: "summarise_security_events", description: "Recorded security events for the case", permission: "case:read",
      run: async (s, c, o) => (await s.events.listByOrg(o)).filter((e) => e.case_id === c).sort((a, b) => a.occurred_at.localeCompare(b.occurred_at)).map((e) => ({ id: e.id, type: e.type, source: e.source, at: e.occurred_at, summary: e.summary })),
    },
    {
      name: "get_referral_metadata", description: "Referral grant metadata (no clinical content)", permission: "referral:read",
      run: async (s, c, o) => {
        const kase = await s.investigations.get(c);
        return (await s.grants.listByOrg(o)).filter((g) => g.specimen_id === kase?.specimen_id).map((g) => ({ grant_id: g.id, grantee: g.grantee_id, status: g.status, purpose: g.purpose, withdrawn_at: g.withdrawn_at }));
      },
    },
  ] satisfies ToolDef[]).map((t) => [t.name, t]),
);

export function bedrockToolSpecs(): BedrockTool[] {
  return Object.values(TOOLS).map((t) => ({
    toolSpec: {
      name: t.name,
      description: t.description,
      inputSchema: { json: { type: "object", properties: { case_id: { type: "string" } }, required: ["case_id"], additionalProperties: false } as never },
    },
  }));
}

export interface ToolOutcome {
  name: string;
  allowed: boolean;
  reason: string;
  result?: unknown;
}

export async function executeTool(
  deps: { store: Store; authz: Authoriser },
  principal: Principal,
  name: string,
  args: unknown,
  boundCaseId: string,
  correlationId: string,
): Promise<ToolOutcome> {
  const auditTool = (allowed: boolean, reason: string) =>
    deps.store.audit.append({
      id: newId("aud"), org_id: principal.org_id, timestamp: nowIso(), actor: principal.id, resource: `ai-tool:${name}`, action: "ai:tool_invocation",
      result: allowed ? "success" : "denied", source: "bedrock", case_id: boundCaseId, correlation_id: correlationId, metadata: { reason },
    });
  const deny = async (reason: string): Promise<ToolOutcome> => {
    await auditTool(false, reason);
    return { name, allowed: false, reason };
  };
  const tool = TOOLS[name];
  if (!tool) return deny(MUTATING_REQUESTS.has(name) ? "mutating action requires authenticated human approval" : "tool not in allowlist");
  const parsed = CaseArgs.safeParse(args);
  if (!parsed.success) return deny("invalid arguments");
  if (parsed.data.case_id !== boundCaseId) return deny("tools are scoped to the investigation being analysed");
  const kase = await deps.store.investigations.get(boundCaseId);
  if (!kase) return deny("case not found");
  const d = await deps.authz.evaluate({ principal, action: tool.permission, resourceId: kase.id, resourceOrg: kase.org_id, correlationId });
  if (d.decision !== "allow") {
    await deps.authz.record(d, kase.id);
    return deny("user not authorised for this tool");
  }
  await auditTool(true, "allowed");
  const raw = await tool.run(deps.store, kase.id, kase.org_id);
  return { name, allowed: true, reason: "allowed", result: JSON.parse(redact(JSON.stringify(raw)).text) };
}
