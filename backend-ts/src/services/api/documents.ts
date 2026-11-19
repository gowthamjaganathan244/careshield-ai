import type { SecurityFinding, Specimen } from "../../models";
import { ClassificationStatus } from "../../models";
import { LimitCursor, parseQuery, type Router } from "../../http/router";
import { hasRole, type Principal } from "../../security/auth";
import { notFound } from "../../utils/errors";
import { paginate } from "../../utils/pagination";
import { context, type Ctx } from "../context";

const SEV = ["informational", "low", "medium", "high", "critical"] as const;

export async function getSpecimen(ctx: Ctx, id: string): Promise<Specimen> {
  const s = await ctx.store.specimens.get(id);
  if (!s) throw notFound();
  return s;
}

/** Least-privilege listing scope (authorisation is still checked per action). */
export async function visibleTo(ctx: Ctx, p: Principal, spec: Specimen): Promise<boolean> {
  if (spec.org_id !== p.org_id) return false;
  if (hasRole(p, "security_admin", "security_analyst", "clinic_admin")) return true;
  if (hasRole(p, "referring_clinician") && spec.owner_id === p.id) return true;
  if (hasRole(p, "specialist")) {
    const grants = await ctx.store.grants.listByOrg(p.org_id);
    return grants.some((g) => g.specimen_id === spec.id && g.grantee_id === p.id && g.status === "active");
  }
  return false;
}

async function summary(ctx: Ctx, spec: Specimen, findings: SecurityFinding[], caseBySpecimen: Map<string, string>) {
  if (!hasRole(ctx.principal, "security_admin", "security_analyst"))
    return { specimen: spec, finding_count: null, highest_severity: null, investigation_id: null };
  const mine = findings.filter((f) => f.specimen_id === spec.id);
  const highest = mine.map((f) => f.provider_severity).sort((a, b) => SEV.indexOf(b) - SEV.indexOf(a))[0] ?? null;
  return { specimen: spec, finding_count: mine.length, highest_severity: highest, investigation_id: caseBySpecimen.get(spec.id) ?? null };
}

async function lookups(ctx: Ctx) {
  const org = ctx.principal.org_id;
  const [findings, cases] = await Promise.all([ctx.store.findings.listByOrg(org), ctx.store.investigations.listByOrg(org)]);
  const caseBySpecimen = new Map<string, string>();
  for (const c of cases) if (c.specimen_id && !caseBySpecimen.has(c.specimen_id)) caseBySpecimen.set(c.specimen_id, c.id);
  return { findings, caseBySpecimen };
}

export function registerDocuments(r: Router) {
  r.add("GET", "/api/documents", async (req, deps) => {
    const ctx = await context(req, deps);
    await ctx.requireOrgAction("document:list");
    const q = parseQuery(req, LimitCursor.extend({ status: ClassificationStatus.optional() }));
    const all = await ctx.store.specimens.listByOrg(ctx.principal.org_id);
    const visible: Specimen[] = [];
    for (const s of all) if ((await visibleTo(ctx, ctx.principal, s)) && (!q.status || s.classification_status === q.status)) visible.push(s);
    visible.sort((a, b) => b.uploaded_at.localeCompare(a.uploaded_at));
    const { findings, caseBySpecimen } = await lookups(ctx);
    const items = await Promise.all(visible.map((s) => summary(ctx, s, findings, caseBySpecimen)));
    return paginate(items, q.limit, q.cursor);
  });

  r.add("GET", "/api/documents/{id}", async (req, deps) => {
    const ctx = await context(req, deps);
    const spec = await getSpecimen(ctx, req.params.id!);
    await ctx.require("document:read_metadata", spec.id, spec.org_id);
    if (!(await visibleTo(ctx, ctx.principal, spec))) throw notFound();
    const { findings, caseBySpecimen } = await lookups(ctx);
    return summary(ctx, spec, findings, caseBySpecimen);
  });

  r.add("GET", "/api/documents/{id}/findings", async (req, deps) => {
    const ctx = await context(req, deps);
    const spec = await getSpecimen(ctx, req.params.id!);
    await ctx.require("finding:read", spec.id, spec.org_id);
    return (await ctx.store.findings.listByOrg(spec.org_id)).filter((f) => f.specimen_id === spec.id);
  });

  r.add("GET", "/api/documents/{id}/annotations", async (req, deps) => {
    const ctx = await context(req, deps);
    const spec = await getSpecimen(ctx, req.params.id!);
    await ctx.require("finding:read", spec.id, spec.org_id);
    return (await ctx.store.annotations.listByOrg(spec.org_id))
      .filter((a) => a.specimen_id === spec.id)
      .map(({ org_id: _o, ...a }) => a);
  });
}

