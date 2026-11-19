"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Bot, Eye, Fingerprint, Loader2, Lock, Send, ShieldCheck, Sparkles, Wrench } from "lucide-react";
import { useState } from "react";
import { apiRequest, ApiError } from "@/lib/api/client";
import { useAITools, useAnalyses, useInvestigations } from "@/lib/api/hooks";
import { AnalysisRecord, ContextPreview } from "@/lib/api/schemas";
import { cn } from "@/lib/cn";
import { SetupRequired } from "@/components/discovery/ClassificationJobs";
import { ProvenanceBadge } from "@/components/ui/badges";
import { EmptyState, ErrorState, LoadingRows } from "@/components/ui/QueryState";
import { AnalysisCard } from "./AnalysisCard";

export const SUGGESTED = [
  "Why did Macie flag this document?",
  "What information was identified?",
  "Is there evidence of public access?",
  "Which permissions should be reviewed?",
  "What happened before this finding?",
  "Which claims are confirmed versus unverified?",
  "What would be a safe next investigation step?",
  "Generate a structured security investigation report.",
];

export function AIInvestigator({ initialCase }: { initialCase?: string | null }) {
  const qc = useQueryClient();
  const cases = useInvestigations();
  const tools = useAITools();
  const [caseId, setCaseId] = useState<string>(initialCase ?? "CS-2026-0142");
  const [question, setQuestion] = useState(SUGGESTED[0]!);
  const [cited, setCited] = useState<string | null>(null);
  const analyses = useAnalyses(caseId);

  const preview = useMutation({
    mutationFn: () => apiRequest("/api/ai/context-preview", ContextPreview, { method: "POST", body: { case_id: caseId, question } }),
  });
  const ask = useMutation({
    mutationFn: () => apiRequest("/api/ai/analyses", AnalysisRecord, { method: "POST", body: { case_id: caseId, question } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["ai", "analyses", caseId] }),
  });
  const review = useMutation({
    mutationFn: (v: { id: string; decision: "approve" | "reject" }) =>
      apiRequest(`/api/ai/analyses/${v.id}/review`, AnalysisRecord, { method: "POST", body: { decision: v.decision, note: `Reviewed in AI Security Analyst (${v.decision})` } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["ai", "analyses", caseId] }),
  });
  const askErr = ask.error instanceof ApiError ? ask.error : null;
  const latest = analyses.data?.[0];

  return (
    <div className="grid gap-4 xl:grid-cols-[300px_minmax(0,1fr)_320px]">
      {/* Left — investigation and evidence context */}
      <section aria-label="Investigation context" className="lab-panel flex flex-col gap-3 p-4">
        <label className="flex flex-col gap-1 text-[11.5px] font-medium text-slate-strong">
          Investigation
          <select
            value={caseId}
            onChange={(e) => {
              setCaseId(e.target.value);
              preview.reset();
              ask.reset();
            }}
            className="h-9 rounded-xl border border-line bg-white px-2 text-[12.5px] text-ink"
          >
            {(cases.data?.items ?? []).map(({ investigation: c }) => (
              <option key={c.id} value={c.id}>
                {c.id} — {c.title.slice(0, 40)}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          onClick={() => preview.mutate()}
          className="inline-flex items-center justify-center gap-1.5 rounded-full bg-white px-3 py-1.5 text-[12px] font-medium ring-1 ring-line hover:ring-line-strong"
        >
          <Eye className="size-3.5" aria-hidden /> Preview evidence sent to the model
        </button>
        {preview.isPending && <LoadingRows rows={3} />}
        {preview.isError && <ErrorState error={preview.error} />}
        {preview.data && (
          <div aria-live="polite" className="space-y-2">
            <p className="text-[11.5px] text-slate-strong">
              {preview.data.items.length} authorised, redacted evidence items · {preview.data.withheld} withheld by policy
            </p>
            <ul className="max-h-[360px] space-y-1.5 overflow-y-auto pr-1">
              {preview.data.items.map((i) => (
                <li key={i.id} className={cn("rounded-xl p-2 text-[11.5px] ring-1", cited === i.id ? "bg-surface-lavender ring-violet" : "bg-porcelain/70 ring-line")}>
                  <p className="lab-mono font-semibold text-violet-strong">{i.id}</p>
                  <p className="text-slate-strong">{i.kind}</p>
                  <p className="mt-0.5 break-words">{i.summary}</p>
                </li>
              ))}
            </ul>
            {preview.data.injection_signals.length > 0 && (
              <p className="rounded-xl bg-warning-soft p-2 text-[11.5px] text-warning-strong">
                Untrusted content contains instruction-like text ({preview.data.injection_signals.join("; ")}). It is fenced as data and cannot change
                instructions.
              </p>
            )}
          </div>
        )}
      </section>

      {/* Centre — conversation */}
      <section aria-label="Analyst conversation" className="lab-panel flex min-w-0 flex-col gap-3 p-4">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Suggested questions">
          {SUGGESTED.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setQuestion(s)}
              className={cn("rounded-full px-2.5 py-1 text-[11.5px] ring-1", question === s ? "bg-surface-lavender text-violet-strong ring-lavender" : "bg-white text-slate-strong ring-line hover:ring-line-strong")}
            >
              {s}
            </button>
          ))}
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            ask.mutate();
          }}
          className="flex items-end gap-2"
        >
          <label className="flex-1">
            <span className="sr-only">Ask the AI investigator</span>
            <textarea
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              maxLength={1000}
              rows={2}
              className="w-full rounded-2xl border border-line bg-white p-3 text-[13px] focus:border-lavender focus:outline-none focus:ring-2 focus:ring-lavender/40"
            />
          </label>
          <button
            type="submit"
            disabled={question.trim().length < 3 || ask.isPending}
            className="grid size-11 place-items-center rounded-full bg-violet-strong text-white shadow-sm disabled:opacity-50"
            aria-label="Ask"
          >
            {ask.isPending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Send className="size-4" aria-hidden />}
          </button>
        </form>
        <div aria-live="polite" className="space-y-2">
          {askErr?.code === "setup_required" && <SetupRequired message={`${askErr.message} The evidence preview shows exactly what would be sent.`} />}
          {askErr && askErr.code !== "setup_required" && <ErrorState error={askErr} />}
        </div>
        <div className="flex flex-col gap-3">
          {analyses.isPending ? (
            <LoadingRows rows={2} />
          ) : analyses.data && analyses.data.length > 0 ? (
            analyses.data.map((a) => <AnalysisCard key={a.id} a={a} onCite={setCited} />)
          ) : (
            <EmptyState title="No AI analyses for this investigation yet" icon={<Sparkles className="size-5 text-violet" aria-hidden />}>
              Answers are grounded only in authorised, redacted evidence and always require human review.
            </EmptyState>
          )}
        </div>
      </section>

      {/* Right — safeguards and review */}
      <div className="flex flex-col gap-4">
        <section aria-label="AI safeguards" className="lab-panel p-4 text-[12.5px]">
          <h2 className="mb-2 flex items-center gap-2 text-[13.5px] font-semibold">
            <ShieldCheck className="size-4 text-violet-strong" aria-hidden /> AI safeguards
          </h2>
          {tools.data && (
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
              <dt className="text-slate-strong">Model</dt>
              <dd className="break-all">{tools.data.model_live ? tools.data.model : "Not configured (synthetic mode)"}</dd>
              <dt className="text-slate-strong">Guardrail</dt>
              <dd>{tools.data.guardrail_configured ? "Configured" : "Not configured"}</dd>
              <dt className="text-slate-strong">System prompt</dt>
              <dd className="lab-mono truncate" title={tools.data.system_prompt_sha256}>
                sha256 {tools.data.system_prompt_sha256.slice(0, 12)}…
              </dd>
            </dl>
          )}
          {latest && (
            <ul className="mt-3 space-y-1 border-t border-line pt-3">
              <li className="flex items-center gap-1.5">
                <Fingerprint className="size-3.5 text-violet-strong" aria-hidden /> Redactions: {Object.values(latest.safeguards.redactions).reduce((a, b) => a + b, 0)}
              </li>
              <li className="flex items-center gap-1.5">
                <Lock className="size-3.5 text-violet-strong" aria-hidden /> Withheld evidence: {latest.safeguards.withheld_evidence}
              </li>
              <li className="flex items-center gap-1.5">
                <Wrench className="size-3.5 text-violet-strong" aria-hidden /> Tools: {latest.tools.filter((t) => t.allowed).length} allowed · {latest.tools.filter((t) => !t.allowed).length} denied
              </li>
              <li>Guardrail action: {latest.safeguards.guardrail_action ?? "n/a"}</li>
              <li>Injection signals: {latest.safeguards.injection_signals.length || "none"}</li>
            </ul>
          )}
          {tools.data && (
            <details className="mt-3 border-t border-line pt-3">
              <summary className="cursor-pointer font-medium">Read-only tool allowlist ({tools.data.read_only_tools.length})</summary>
              <ul className="mt-1 space-y-0.5 text-[11.5px] text-slate-strong">
                {tools.data.read_only_tools.map((t) => (
                  <li key={t.name}>
                    <span className="lab-mono text-ink">{t.name}</span> · {t.permission}
                  </li>
                ))}
              </ul>
              <p className="mt-1 text-[11.5px] text-slate-strong">Human approval only: {tools.data.human_approval_only.join(", ")}</p>
            </details>
          )}
        </section>
        <section aria-label="Human review" className="lab-panel p-4 text-[12.5px]">
          <h2 className="mb-2 flex items-center gap-2 text-[13.5px] font-semibold">
            <Bot className="size-4 text-violet-strong" aria-hidden /> Human review
          </h2>
          {!latest ? (
            <p className="text-slate-strong">No analysis awaiting review.</p>
          ) : (
            <>
              <p>
                Status: <span className="font-medium">{latest.human_review.status}</span>
              </p>
              <ProvenanceBadge provenance={latest.provenance} className="mt-1" />
              {latest.human_review.status === "pending" && (
                <div className="mt-2 flex gap-2">
                  <button type="button" onClick={() => review.mutate({ id: latest.id, decision: "approve" })} className="rounded-full bg-violet-strong px-3 py-1.5 text-[12px] font-medium text-white">
                    Approve
                  </button>
                  <button type="button" onClick={() => review.mutate({ id: latest.id, decision: "reject" })} className="rounded-full bg-white px-3 py-1.5 text-[12px] font-medium ring-1 ring-line">
                    Reject
                  </button>
                </div>
              )}
              {review.isError && <ErrorState error={review.error} className="mt-2" />}
            </>
          )}
        </section>
      </div>
    </div>
  );
}
