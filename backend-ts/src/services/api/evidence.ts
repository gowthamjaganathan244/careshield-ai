/** Evidence Theatre: redacted preview, lens evidence, exposure trace, review actions. */
import { z } from "zod";
import type { InvestigationState, ReviewDecision } from "../../models";
import { InvestigationState as StateEnum } from "../../models";
import { parseBody, Reply, type Router } from "../../http/router";
import { ROLE_ACTIONS } from "../../security/authz";
import { ApiError, notFound } from "../../utils/errors";
import { newId, nowIso } from "../../utils/ids";
import type { PostureCheck } from "../adapters";
import { context, type Ctx } from "../context";
import { audit, recordEvent } from "../records";
import { buildOverview } from "./graph";
import { getCase } from "./investigations";

const NOT_EVALUATED: [string, string][] = [
  ["s3_default_encryption", "Default encryption is SSE-KMS"],
  ["s3_public_access_block", "S3 Block Public Access (bucket)"],
  ["s3_versioning", "Object versioning"],
  ["s3_policy_not_public", "Bucket policy not public"],
];

const TRANSITIONS: Record<InvestigationState, InvestigationState[]> = {
  open: ["triage", "in_review"],
  triage: ["in_review", "open"],
  in_review: ["contained", "triage", "closed"],
  contained: ["closed", "in_review"],
  closed: ["in_review"],
};

async function reviewEvent(ctx: Ctx, caseId: string, type: string, summary: string, action: string) {
  const now = nowIso();
  await recordEvent(ctx.store, {
    org_id: ctx.principal.org_id, case_id: caseId, correlation_id: ctx.correlationId, type, source: "reviewer",
    occurred_at: now, ingested_at: now, summary, actor: ctx.principal.id, resource: caseId,
  });
  await audit(ctx, action, caseId, "success", { caseId });
}

export function registerEvidence(r: Router) {
  r.add("GET", "/api/documents/{id}/preview", async (req, deps) => {
    const ctx = await context(req, deps);
    const spec = await ctx.store.specimens.get(req.params.id!);
    if (!spec) throw notFound();
    await ctx.require("document:view_redacted", spec.id, spec.org_id);
    const lines = await ctx.store.previews(spec.id);
    if (!lines?.length)
      return { specimen_id: spec.id, available: false, pages: spec.pages, lines: [], note: "No validated redacted rendering for this document. Findings are shown at document/page level." };
    return { specimen_id: spec.id, available: true, pages: spec.pages, lines, note: "Redacted synthetic rendering. Sensitive values are masked and never sent to the browser." };
  });

  r.add("GET", "/api/investigations/{id}/access", async (req, deps) => {
    const ctx = await context(req, deps);
    const inv = await getCase(ctx, req.params.id!);
    const spec = inv.specimen_id ? await ctx.store.specimens.get(inv.specimen_id) : undefined;
    const posture = spec && deps.adapters.storage.live ? await deps.adapters.storage.posture(spec.bucket) : [];
    const pab = posture.find((c) => c.key === "s3_public_access_block");
    const [grants, decisions] = await Promise.all([ctx.store.grants.listByOrg(inv.org_id), ctx.store.decisions.listByOrg(inv.org_id)]);
    const sid = spec?.id ?? null;
    return {
      specimen_id: sid,
      owner_id: spec?.owner_id ?? null,
      grants: grants.filter((g) => g.specimen_id === sid),
      decisions: decisions.filter((d) => d.resource_id === sid).sort((a, b) => a.evaluated_at.localeCompare(b.evaluated_at)),
      application_policy: [
        { action: "document:view", roles: [...ROLE_ACTIONS["document:view"]!].sort(), conditions: "Owner, or specialist with an active, unexpired referral grant (checked per request)" },
        { action: "document:view_redacted", roles: [...ROLE_ACTIONS["document:view_redacted"]!].sort(), conditions: "Redacted rendering only; raw values never returned" },
      ],
      iam: posture.length
        ? { status: "verified", detail: "IAM/S3 configuration read live from AWS" }
        : { status: "not_evaluated", detail: "Not evaluated — AWS not connected. Sensitive data alone does not imply public exposure." },
      public_access: pab?.status === "passed" ? "not_public_verified" : "not_evaluated",
      note: "Access shown here is application-mediated authorisation. No public access is inferred from findings.",
    };
  });

  r.add("GET", "/api/investigations/{id}/encryption", async (req, deps) => {
    const ctx = await context(req, deps);
    const inv = await getCase(ctx, req.params.id!);
    const spec = inv.specimen_id ? await ctx.store.specimens.get(inv.specimen_id) : undefined;
    let checks: PostureCheck[] = spec && deps.adapters.storage.live ? await deps.adapters.storage.posture(spec.bucket) : [];
    if (!checks.length) checks = NOT_EVALUATED.map(([key, label]) => ({ key, label, status: "not_evaluated", detail: "AWS not connected" }));
    return {
      specimen_id: spec?.id ?? null,
      object_encryption: spec?.encryption ?? null,
      bucket_checks: checks,
      verified: Boolean(spec?.encryption.verified),
      note: "Key references only — no key material is ever retrieved or displayed.",
    };
  });

  r.add("GET", "/api/investigations/{id}/consent", async (req, deps) => {
    const ctx = await context(req, deps);
    const inv = await getCase(ctx, req.params.id!);
    const sid = inv.specimen_id;
    const [consents, grants, decisions] = await Promise.all([
      ctx.store.consents.listByOrg(inv.org_id), ctx.store.grants.listByOrg(inv.org_id), ctx.store.decisions.listByOrg(inv.org_id),
    ]);
    return {
      consents: consents.filter((c) => c.specimen_id === sid),
      grants: grants.filter((g) => g.specimen_id === sid),
      decisions: decisions.filter((d) => d.resource_id === sid).sort((a, b) => a.evaluated_at.localeCompare(b.evaluated_at)),
      note: "Synthetic, application-specific access-withdrawal scenario. It does not imply that all Australian GP-to-specialist referrals legally require express patient consent.",
    };
  });

  r.add("GET", "/api/investigations/{id}/graph", async (req, deps) => {
    const ctx = await context(req, deps);
    const inv = await getCase(ctx, req.params.id!);
    return buildOverview(ctx.store, inv.org_id, inv.id);
  });

  r.add("GET", "/api/investigations/{id}/reviews", async (req, deps) => {
    const ctx = await context(req, deps);
    const inv = await getCase(ctx, req.params.id!);
    return (await ctx.store.reviews.listByOrg(inv.org_id)).filter((x) => x.case_id === inv.id).sort((a, b) => a.created_at.localeCompare(b.created_at));
  });

  r.add("POST", "/api/investigations/{id}/notes", async (req, deps) => {
    const ctx = await context(req, deps);
    const inv = await getCase(ctx, req.params.id!, "case:note");
    const { note } = parseBody(req, z.object({ note: z.string().trim().min(1).max(2000) }));
    const review: ReviewDecision = { id: newId("rev"), org_id: inv.org_id, case_id: inv.id, reviewer_id: ctx.principal.id, decision: "note", note, target_id: null, created_at: nowIso() };
    await ctx.store.reviews.put(review);
    await ctx.store.investigations.put({ ...inv, last_activity_at: review.created_at });
    await reviewEvent(ctx, inv.id, "review.note_added", "Review note added", "case:note");
    return new Reply(201, review);
  });

  r.add("PATCH", "/api/investigations/{id}/status", async (req, deps) => {
    const ctx = await context(req, deps);
    const body = parseBody(req, z.object({ state: StateEnum, reason: z.string().trim().min(3).max(500) }));
    // Closing requires the dedicated case:close permission (security administrators only).
    const action = body.state === "closed" ? "case:close" : "case:update";
    const inv = await getCase(ctx, req.params.id!, action);
    if (!TRANSITIONS[inv.state].includes(body.state)) throw new ApiError(409, "invalid_transition", `Cannot move a case from ${inv.state} to ${body.state}`);
    const review: ReviewDecision = {
      id: newId("rev"), org_id: inv.org_id, case_id: inv.id, reviewer_id: ctx.principal.id, decision: "approve",
      note: `Status ${inv.state} → ${body.state}: ${body.reason}`, target_id: inv.id, created_at: nowIso(),
    };
    await ctx.store.investigations.put({ ...inv, state: body.state, last_activity_at: review.created_at });
    await ctx.store.reviews.put(review);
    await reviewEvent(ctx, inv.id, "investigation.status_changed", `Status changed ${inv.state} → ${body.state}`, action);
    return review;
  });
}
