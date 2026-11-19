import type { Router } from "../../http/router";
import { context } from "../context";

const SERVICES: [string, string][] = [
  ["s3", "Amazon S3 (private intake)"],
  ["kms", "AWS KMS"],
  ["macie", "Amazon Macie"],
  ["guardduty", "Amazon GuardDuty"],
  ["securityhub", "AWS Security Hub CSPM"],
  ["cloudtrail", "AWS CloudTrail data events"],
  ["bedrock", "Amazon Bedrock"],
  ["cognito", "Amazon Cognito"],
  ["verifiedpermissions", "Amazon Verified Permissions"],
  ["stepfunctions", "AWS Step Functions"],
];

export function registerCore(r: Router) {
  r.add("GET", "/api/health", async () => ({ status: "ok" }));

  r.add("GET", "/api/me", async (req, deps) => {
    const { principal: p } = await context(req, deps);
    return { id: p.id, org_id: p.org_id, display_name: p.display_name, roles: [...p.roles].sort(), mfa: p.mfa, auth_method: p.auth_method };
  });

  r.add("GET", "/api/environment", async (req, deps) => {
    const ctx = await context(req, deps);
    await ctx.requireOrgAction("environment:read");
    const s = deps.settings;
    const org = await deps.store.organisations.get(ctx.principal.org_id);
    const integrations = SERVICES.map(([key, name]) =>
      s.dataMode === "synthetic"
        ? { key, name, status: "synthetic_fixture", detail: "Not connected — local synthetic fixtures. Not evaluated." }
        : { key, name, status: "not_configured", detail: "Not yet verified" },
    );
    const events = await deps.store.events.listByOrg(ctx.principal.org_id);
    const latest = events.map((e) => e.ingested_at ?? e.occurred_at).sort().at(-1) ?? null;
    return {
      organisation: org?.name ?? ctx.principal.org_id,
      environment: s.environment,
      region: s.region,
      data_mode: s.dataMode,
      auth_mode: s.authMode,
      synthetic: s.dataMode === "synthetic",
      data_freshness: latest,
      integrations,
    };
  });
}
