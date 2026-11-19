/** Per-request context: principal, correlation ID and the authorisation gate. */
import type { AuthorisationDecision, Specimen } from "../models";
import type { AppDeps, Request } from "../http/router";
import { resolvePrincipal, type Principal } from "../security/auth";
import { ApiError } from "../utils/errors";

// ALLOW decisions for these actions are recorded too (denials are always recorded).
export const SENSITIVE_ACTIONS = new Set([
  "document:view", "document:view_redacted", "document:upload", "classification:request", "case:update", "case:close",
  "ai:analyze", "ai:review", "ai:lab", "referral:create", "referral:grant", "referral:withdraw", "report:generate",
  "incident:respond", "incident:approve",
]);

export class Ctx {
  constructor(
    public readonly principal: Principal,
    public readonly correlationId: string,
    public readonly deps: AppDeps,
  ) {}

  get store() {
    return this.deps.store;
  }
  get settings() {
    return this.deps.settings;
  }

  async require(action: string, resourceId: string, resourceOrg: string, opts: { caseId?: string | null; specimen?: Specimen } = {}): Promise<AuthorisationDecision> {
    const d = await this.deps.authz.evaluate({
      principal: this.principal, action, resourceId, resourceOrg, correlationId: this.correlationId, specimen: opts.specimen,
    });
    if (d.decision === "deny" || SENSITIVE_ACTIONS.has(action)) await this.deps.authz.record(d, opts.caseId ?? null);
    if (d.decision === "deny") {
      // Do not disclose the existence of other tenants' resources.
      if (d.reasons.includes("deny:organisation-mismatch")) throw new ApiError(404, "not_found", "Resource not found");
      throw new ApiError(403, "forbidden", "You are not authorised to perform this action");
    }
    return d;
  }

  requireOrgAction(action: string) {
    return this.require(action, this.principal.org_id, this.principal.org_id);
  }
}

export async function context(req: Request, deps: AppDeps): Promise<Ctx> {
  const principal = await resolvePrincipal(req.headers, req.claims, deps.settings, deps.store);
  return new Ctx(principal, req.correlationId, deps);
}
