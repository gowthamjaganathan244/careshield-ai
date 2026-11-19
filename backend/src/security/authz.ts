/**
 * Default-deny authorisation.
 *
 * The local policy engine mirrors infra/policies/careshield.cedar. In AWS mode the
 * role/resource decision can additionally be confirmed by Amazon Verified
 * Permissions (see verifiedPermissions.ts). Either way, *current* referral grant
 * state is read from the store on every request — never from a token — and the
 * AI model never participates in authorisation decisions.
 */
import type { AuthorisationDecision, Role, Specimen } from "../models";
import type { Store } from "../data/store";
import { newId, nowIso } from "../utils/ids";
import { hasRole, type Principal } from "./auth";

const SA: Role = "security_admin";
const AN: Role = "security_analyst";
const CA: Role = "clinic_admin";
const GP: Role = "referring_clinician";
const SP: Role = "specialist";

/** Role → permitted actions (resource-independent part of the policy). */
export const ROLE_ACTIONS: Record<string, readonly Role[]> = {
  "environment:read": [SA, AN, CA, GP, SP],
  "document:list": [SA, AN, CA, GP, SP],
  "document:read_metadata": [SA, AN, CA, GP, SP],
  "document:view_redacted": [SA, AN],
  "document:view": [CA, GP, SP], // further constrained per resource
  "document:upload": [SA, CA, GP],
  "classification:request": [SA, AN],
  "classification:read": [SA, AN],
  "finding:read": [SA, AN],
  "finding:update": [SA, AN],
  "case:read": [SA, AN],
  "case:update": [SA, AN],
  "case:note": [SA, AN],
  "case:close": [SA],
  "ai:analyze": [SA, AN],
  "ai:review": [SA, AN],
  "ai:lab": [SA, AN],
  "threat:read": [SA, AN],
  "referral:create": [GP],
  "referral:grant": [GP, CA, SA],
  "referral:withdraw": [GP, CA, SA],
  "referral:read": [SA, AN, CA, GP, SP],
  "audit:read": [SA, AN, CA],
  "report:generate": [SA, AN],
  "posture:read": [SA, AN],
  "incident:respond": [SA, AN],
  "incident:approve": [SA],
};

export interface EvaluateInput {
  principal: Principal;
  action: string;
  resourceId: string;
  resourceOrg: string;
  correlationId: string;
  specimen?: Specimen;
}

export class Authoriser {
  constructor(
    private readonly store: Store,
    private readonly clock: () => Date = () => new Date(),
  ) {}

  async evaluate({ principal, action, resourceId, resourceOrg, correlationId, specimen }: EvaluateInput): Promise<AuthorisationDecision> {
    let decision: "allow" | "deny" = "deny";
    let reasons: string[] = [];
    let grantId: string | null = null;
    const allowed = ROLE_ACTIONS[action];
    if (!allowed) reasons = ["deny:unknown-action"];
    else if (principal.org_id !== resourceOrg) reasons = ["deny:organisation-mismatch"];
    else if (!allowed.some((r) => principal.roles.has(r))) reasons = ["deny:role-not-permitted"];
    else if (action === "document:view") ({ decision, grantId, reasons } = await this.documentView(principal, specimen));
    else {
      decision = "allow";
      reasons = [`policy:role-${allowed.filter((r) => principal.roles.has(r)).sort()[0]}`];
    }
    return {
      id: newId("authz"),
      org_id: principal.org_id,
      principal_id: principal.id,
      action,
      resource_id: resourceId,
      decision,
      reasons,
      grant_id: grantId,
      evaluated_at: this.clock().toISOString(),
      correlation_id: correlationId,
      engine: "local_policy",
      provenance: "application",
    };
  }

  private async documentView(p: Principal, spec?: Specimen): Promise<{ decision: "allow" | "deny"; grantId: string | null; reasons: string[] }> {
    if (!spec) return { decision: "deny", grantId: null, reasons: ["deny:resource-not-found"] };
    if (hasRole(p, CA, GP) && spec.owner_id === p.id) return { decision: "allow", grantId: null, reasons: ["policy:owner-access"] };
    if (hasRole(p, CA) && spec.kind !== "referral_letter") return { decision: "allow", grantId: null, reasons: ["policy:clinic-admin-clinical-records"] };
    if (hasRole(p, SP)) {
      // Authoritative, current grant state — evaluated fresh on every request.
      const now = this.clock().getTime();
      const grants = await this.store.grants.listByOrg(spec.org_id);
      const g = grants.find(
        (g) =>
          g.specimen_id === spec.id &&
          g.grantee_id === p.id &&
          g.status === "active" &&
          Date.parse(g.valid_from) <= now &&
          now <= Date.parse(g.valid_until) &&
          g.permissions.includes("read"),
      );
      if (g) return { decision: "allow", grantId: g.id, reasons: ["policy:specialist-active-referral-grant", `grant:${g.id}`] };
      return { decision: "deny", grantId: null, reasons: ["deny:no-active-referral-grant"] };
    }
    return { decision: "deny", grantId: null, reasons: ["deny:not-owner-or-grantee"] };
  }

  /** Persist the decision and an audit event (denials included). */
  async record(decision: AuthorisationDecision, caseId: string | null = null): Promise<void> {
    await this.store.decisions.put(decision);
    await this.store.audit.append({
      id: newId("aud"),
      org_id: decision.org_id,
      timestamp: decision.evaluated_at ?? nowIso(),
      actor: decision.principal_id,
      resource: decision.resource_id,
      action: decision.action,
      result: decision.decision === "allow" ? "success" : "denied",
      source: "application",
      case_id: caseId,
      correlation_id: decision.correlation_id,
    });
  }
}
