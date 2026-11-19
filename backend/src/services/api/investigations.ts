import type { Investigation, SecurityEvent } from "../../models";
import { InvestigationState } from "../../models";
import { LimitCursor, parseQuery, type Router } from "../../http/router";
import { notFound } from "../../utils/errors";
import { paginate } from "../../utils/pagination";
import { context, type Ctx } from "../context";

export async function getCase(ctx: Ctx, id: string, action = "case:read"): Promise<Investigation> {
  const inv = await ctx.store.investigations.get(id);
  if (!inv) throw notFound();
  await ctx.require(action, inv.id, inv.org_id, { caseId: inv.id });
  return inv;
}

export function buildTimeline(events: SecurityEvent[], caseId: string) {
  const byOcc = [...events].sort((a, b) => a.occurred_at.localeCompare(b.occurred_at) || a.id.localeCompare(b.id));
  const byIng = [...events].sort((a, b) => (a.ingested_at ?? a.occurred_at).localeCompare(b.ingested_at ?? b.occurred_at) || a.id.localeCompare(b.id));
  return {
    case_id: caseId,
    events: byOcc,
    ordering: "source_occurred_at",
    out_of_order_ingestion: byOcc.filter((e, i) => byIng[i]?.id !== e.id).map((e) => e.id),
  };
}

export function registerInvestigations(r: Router) {
  r.add("GET", "/api/investigations", async (req, deps) => {
    const ctx = await context(req, deps);
    await ctx.requireOrgAction("case:read");
    const q = parseQuery(req, LimitCursor.extend({ state: InvestigationState.optional() }));
    const org = ctx.principal.org_id;
    const [cases, users, specs] = await Promise.all([ctx.store.investigations.listByOrg(org), ctx.store.users.listByOrg(org), ctx.store.specimens.listByOrg(org)]);
    const names = new Map(users.map((u) => [u.id, u.display_name]));
    const files = new Map(specs.map((s) => [s.id, s.filename]));
    const items = cases
      .filter((c) => !q.state || c.state === q.state)
      .sort((a, b) => b.last_activity_at.localeCompare(a.last_activity_at))
      .map((c) => ({ investigation: c, owner_name: names.get(c.owner_id) ?? c.owner_id, specimen_filename: c.specimen_id ? (files.get(c.specimen_id) ?? null) : null }));
    return paginate(items, q.limit, q.cursor);
  });

  r.add("GET", "/api/investigations/{id}", async (req, deps) => {
    const ctx = await context(req, deps);
    const inv = await getCase(ctx, req.params.id!);
    const s = ctx.store;
    const [owner, specimen, findings, evidence] = await Promise.all([
      s.users.get(inv.owner_id),
      inv.specimen_id ? s.specimens.get(inv.specimen_id) : Promise.resolve(undefined),
      s.findings.listByOrg(inv.org_id),
      s.evidence.listByOrg(inv.org_id),
    ]);
    return {
      investigation: inv,
      specimen: specimen ?? null,
      findings: inv.finding_ids.map((id) => findings.find((f) => f.id === id)).filter(Boolean),
      evidence: evidence.filter((e) => e.case_id === inv.id),
      owner_name: owner?.display_name ?? inv.owner_id,
    };
  });

  r.add("GET", "/api/investigations/{id}/timeline", async (req, deps) => {
    const ctx = await context(req, deps);
    const inv = await getCase(ctx, req.params.id!);
    return buildTimeline((await ctx.store.events.listByOrg(inv.org_id)).filter((e) => e.case_id === inv.id), inv.id);
  });

  r.add("GET", "/api/investigations/{id}/evidence", async (req, deps) => {
    const ctx = await context(req, deps);
    const inv = await getCase(ctx, req.params.id!);
    return (await ctx.store.evidence.listByOrg(inv.org_id)).filter((e) => e.case_id === inv.id);
  });

  r.add("GET", "/api/events", async (req, deps) => {
    const ctx = await context(req, deps);
    await ctx.requireOrgAction("case:read");
    const q = parseQuery(req, LimitCursor.extend({ limit: LimitCursor.shape.limit.default(20) }));
    const items = (await ctx.store.events.listByOrg(ctx.principal.org_id)).sort(
      (a, b) => b.occurred_at.localeCompare(a.occurred_at) || b.id.localeCompare(a.id),
    );
    return paginate(items, q.limit, q.cursor);
  });
}
