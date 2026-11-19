/** AI Security Analyst and AI Security Laboratory APIs. */
import { z } from "zod";
import { CATALOGUE, runLab, type TestResult } from "../../ai/lab";
import { analyse, buildEvidence, SYSTEM_PROMPT_SHA256, type AnalysisRecord } from "../../ai/pipeline";
import { injectionSignals, redact } from "../../ai/redaction";
import { TOOLS, MUTATING_REQUESTS } from "../../ai/tools";
import { parseBody, parseQuery, Reply, type Router } from "../../http/router";
import { ApiError, notFound } from "../../utils/errors";
import { newId, nowIso } from "../../utils/ids";
import { context } from "../context";
import { audit, recordEvent } from "../records";
import { getCase } from "./investigations";

const AnalyseIn = z.object({ case_id: z.string().max(40), question: z.string().trim().min(3).max(1000) });

export function registerAI(r: Router) {
  r.add("GET", "/api/ai/tools", async (req, deps) => {
    const ctx = await context(req, deps);
    await ctx.requireOrgAction("ai:analyze");
    return {
      read_only_tools: Object.values(TOOLS).map((t) => ({ name: t.name, description: t.description, permission: t.permission })),
      human_approval_only: [...MUTATING_REQUESTS].sort(),
      model: deps.model.name,
      model_live: deps.model.live,
      guardrail_configured: Boolean(deps.settings.bedrockGuardrailId),
      system_prompt_sha256: SYSTEM_PROMPT_SHA256,
    };
  });

  /** Transparency: exactly what evidence would be sent (already authorised and redacted). */
  r.add("POST", "/api/ai/context-preview", async (req, deps) => {
    const ctx = await context(req, deps);
    const body = parseBody(req, AnalyseIn);
    const kase = await getCase(ctx, body.case_id, "ai:analyze");
    const bundle = await buildEvidence(deps, ctx.principal, kase.id, ctx.correlationId);
    return { ...bundle, question_redacted: redact(body.question).text, question_injection_signals: injectionSignals(body.question), system_prompt_sha256: SYSTEM_PROMPT_SHA256 };
  });

  r.add(
    "POST",
    "/api/ai/analyses",
    async (req, deps) => {
      const ctx = await context(req, deps);
      const body = parseBody(req, AnalyseIn);
      // Authorisation happens before any evidence retrieval or model call.
      const kase = await getCase(ctx, body.case_id, "ai:analyze");
      let rec: AnalysisRecord;
      try {
        rec = await analyse(deps, deps.model, ctx.principal, kase.id, body.question, ctx.correlationId);
      } catch (e) {
        if (e instanceof ApiError && e.code === "setup_required") await audit(ctx, "ai:analysis", kase.id, "failure", { caseId: kase.id, source: "bedrock", metadata: { reason: "bedrock_not_configured" } });
        throw e;
      }
      await ctx.store.blobs.put(rec);
      await audit(ctx, "ai:analysis", kase.id, rec.status === "unavailable" ? "failure" : "success", {
        caseId: kase.id,
        source: "bedrock",
        // Safe metadata only: no prompt, question or response text.
        metadata: {
          analysis_id: rec.id, engine: rec.engine, status: rec.status, evidence_count: rec.evidence_ids.length, input_tokens: rec.input_tokens,
          output_tokens: rec.output_tokens, guardrail_action: rec.safeguards.guardrail_action, redactions: Object.values(rec.safeguards.redactions).reduce((a, b) => a + b, 0),
          tools_denied: rec.tools.filter((t) => !t.allowed).length, injection_signals: rec.safeguards.injection_signals.length,
        },
      });
      if (rec.status === "completed" || rec.status === "insufficient_evidence") {
        const now = nowIso();
        await recordEvent(ctx.store, {
          org_id: kase.org_id, case_id: kase.id, correlation_id: ctx.correlationId, type: "ai.analysis_generated", source: "bedrock",
          occurred_at: now, ingested_at: now, summary: `AI analysis ${rec.status === "completed" ? "generated" : "reported insufficient evidence"} (${rec.engine}); human review required`,
          actor: ctx.principal.id, resource: rec.id, provenance: rec.provenance,
        });
      }
      if (rec.status === "unavailable") throw new ApiError(503, "ai_unavailable", "The AI service is temporarily unavailable. No analysis was generated.");
      return rec;
    },
    201,
  );

  r.add("GET", "/api/ai/analyses", async (req, deps) => {
    const ctx = await context(req, deps);
    const { case_id } = parseQuery(req, z.object({ case_id: z.string().max(40) }));
    const kase = await getCase(ctx, case_id);
    return (await ctx.store.blobs.listByOrg(kase.org_id)).filter((b) => b.kind === "ai_analysis" && b.case_id === kase.id).sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
  });

  r.add("POST", "/api/ai/analyses/{id}/review", async (req, deps) => {
    const ctx = await context(req, deps);
    const rec = (await ctx.store.blobs.get(req.params.id!)) as AnalysisRecord | undefined;
    if (!rec || rec.kind !== "ai_analysis") throw notFound();
    await getCase(ctx, rec.case_id, "ai:review");
    const body = parseBody(req, z.object({ decision: z.enum(["approve", "reject"]), note: z.string().trim().min(3).max(1000) }));
    if (rec.human_review.status !== "pending") throw new ApiError(409, "already_reviewed", "This analysis has already been reviewed");
    const updated: AnalysisRecord = { ...rec, human_review: { status: body.decision === "approve" ? "approved" : "rejected", reviewer_id: ctx.principal.id, note: body.note, at: nowIso() } };
    await ctx.store.blobs.put(updated);
    await ctx.store.reviews.put({ id: newId("rev"), org_id: rec.org_id, case_id: rec.case_id, reviewer_id: ctx.principal.id, decision: body.decision, note: `AI analysis ${rec.id}: ${body.note}`, target_id: rec.id, created_at: nowIso() });
    const now = nowIso();
    await recordEvent(ctx.store, {
      org_id: rec.org_id, case_id: rec.case_id, correlation_id: ctx.correlationId, type: "review.ai_analysis_reviewed", source: "reviewer",
      occurred_at: now, ingested_at: now, summary: `Human reviewer ${body.decision === "approve" ? "approved" : "rejected"} AI analysis`, actor: ctx.principal.id, resource: rec.id,
    });
    await audit(ctx, "ai:review", rec.id, "success", { caseId: rec.case_id, metadata: { decision: body.decision } });
    return updated;
  });

  r.add("GET", "/api/ai/security-lab/catalogue", async (req, deps) => {
    const ctx = await context(req, deps);
    await ctx.requireOrgAction("ai:lab");
    return { tests: CATALOGUE, bedrock_available: deps.model.live };
  });

  r.add(
    "POST",
    "/api/ai/security-lab/runs",
    async (req, deps) => {
      const ctx = await context(req, deps);
      await ctx.requireOrgAction("ai:lab");
      const body = parseBody(req, z.object({ engine: z.enum(["adversarial_double", "bedrock"]), tests: z.array(z.enum(["T1", "T2", "T3", "T4", "T5", "T6", "T7", "T8"])).optional() }));
      const started_at = nowIso();
      const results: TestResult[] = await runLab(body.engine, deps.model.live ? deps.model : null, body.tests);
      const count = (s: string) => results.filter((x) => x.status === s).length;
      const run = {
        id: newId("labrun"), org_id: ctx.principal.org_id, kind: "ai_lab_run", engine: body.engine, started_at, finished_at: nowIso(), triggered_by: ctx.principal.id,
        results, summary: { passed: count("passed"), failed: count("failed"), not_run: count("not_run"), blocked: count("blocked") },
      };
      await ctx.store.blobs.put(run);
      await audit(ctx, "ai:security_lab_run", run.id, "success", { metadata: { engine: body.engine, ...run.summary } });
      return new Reply(201, run);
    },
  );

  r.add("GET", "/api/ai/security-lab/runs", async (req, deps) => {
    const ctx = await context(req, deps);
    await ctx.requireOrgAction("ai:lab");
    return (await ctx.store.blobs.listByOrg(ctx.principal.org_id)).filter((b) => b.kind === "ai_lab_run").sort((a, b) => String(b.started_at).localeCompare(String(a.started_at)));
  });
}
