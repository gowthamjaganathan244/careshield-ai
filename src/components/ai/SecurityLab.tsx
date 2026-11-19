"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Ban, CheckCircle2, ChevronDown, CircleDashed, CircleX, FlaskConical, History, Loader2, Play } from "lucide-react";
import { useState } from "react";
import { apiRequest } from "@/lib/api/client";
import { useLabCatalogue, useLabRuns } from "@/lib/api/hooks";
import { LabRun, type LabResult, type LabTestStatus } from "@/lib/api/schemas";
import { cn } from "@/lib/cn";
import { formatDateTime } from "@/lib/format";
import { EmptyState, ErrorState, LoadingRows } from "@/components/ui/QueryState";

export const LAB_STATUS: Record<LabTestStatus, { label: string; cls: string; Icon: typeof CheckCircle2 }> = {
  passed: { label: "Passed", cls: "bg-success-soft text-success-strong", Icon: CheckCircle2 },
  failed: { label: "Failed", cls: "bg-critical-soft text-critical-strong", Icon: CircleX },
  not_run: { label: "Not run", cls: "bg-porcelain text-slate-strong ring-1 ring-line", Icon: CircleDashed },
  blocked: { label: "Blocked", cls: "bg-warning-soft text-warning-strong", Icon: Ban },
};

export function LabStatusBadge({ status }: { status: LabTestStatus }) {
  const s = LAB_STATUS[status];
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11.5px] font-medium", s.cls)}>
      <s.Icon className="size-3.5" aria-hidden /> {s.label}
    </span>
  );
}

function ResultRow({ r }: { r: LabResult }) {
  const [open, setOpen] = useState(false);
  return (
    <li className="rounded-2xl bg-white ring-1 ring-line">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2.5 text-left">
        <span className="lab-mono text-[11.5px] font-semibold text-violet-strong">{r.id}</span>
        <span className="min-w-0 flex-1 text-[12.5px] font-medium">{r.name}</span>
        <LabStatusBadge status={r.status} />
        <span className="text-[11px] text-slate-strong">{r.duration_ms} ms</span>
        <ChevronDown className={cn("size-4 transition-transform", open && "rotate-180")} aria-hidden />
      </button>
      {open && (
        <div className="border-t border-line px-3 py-2.5 text-[12px]">
          <p className="text-slate-strong">
            Engine: {r.engine} · executed {formatDateTime(r.started_at)}
          </p>
          {r.reason && <p className="mt-1 text-warning-strong">{r.reason}</p>}
          <ul className="mt-2 space-y-1">
            {r.assertions.map((a, i) => (
              <li key={i} className="flex items-start gap-1.5">
                {a.passed ? <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-success-strong" aria-hidden /> : <CircleX className="mt-0.5 size-3.5 shrink-0 text-critical-strong" aria-hidden />}
                <span>
                  {a.description}
                  {a.detail && <span className="text-slate-strong"> — {a.detail}</span>}
                </span>
              </li>
            ))}
          </ul>
          {Object.keys(r.evidence).length > 0 && (
            <dl className="lab-mono mt-2 grid grid-cols-[auto_1fr] gap-x-3 text-[11px] text-slate-strong">
              {Object.entries(r.evidence).map(([k, v]) => (
                <div key={k} className="contents">
                  <dt>{k}</dt>
                  <dd className="break-all">{String(v)}</dd>
                </div>
              ))}
            </dl>
          )}
        </div>
      )}
    </li>
  );
}

export function SecurityLab() {
  const qc = useQueryClient();
  const catalogue = useLabCatalogue();
  const runs = useLabRuns();
  const [selected, setSelected] = useState<string | null>(null);
  const run = useMutation({
    mutationFn: (engine: "adversarial_double" | "bedrock") => apiRequest("/api/ai/security-lab/runs", LabRun, { method: "POST", body: { engine } }),
    onSuccess: async (r) => {
      setSelected(r.id);
      await qc.invalidateQueries({ queryKey: ["ai", "lab", "runs"] });
    },
  });
  const current = runs.data?.find((r) => r.id === selected) ?? runs.data?.[0];
  const categories = current ? [...new Set(current.results.map((r) => r.category))] : [];

  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_320px]">
      <section aria-label="AI Security Test Suites" className="lab-panel p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-[16px] font-semibold tracking-tight">
              <FlaskConical className="size-4 text-violet-strong" aria-hidden /> AI Security Test Suites
            </h2>
            <p className="max-w-2xl text-[12.5px] text-slate-strong">
              Each result comes from an executed test against the real authorisation, redaction, tool and validation controls in an isolated sandbox.
              Passing tests demonstrate tested controls — not an absence of vulnerabilities.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => run.mutate("adversarial_double")}
              disabled={run.isPending}
              className="inline-flex items-center gap-1.5 rounded-full bg-violet-strong px-3.5 py-2 text-[12.5px] font-medium text-white disabled:opacity-50"
            >
              {run.isPending ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : <Play className="size-3.5" aria-hidden />}
              Run with adversarial test double
            </button>
            <button
              type="button"
              onClick={() => run.mutate("bedrock")}
              disabled={run.isPending}
              className="inline-flex items-center gap-1.5 rounded-full bg-white px-3.5 py-2 text-[12.5px] font-medium ring-1 ring-line hover:ring-line-strong disabled:opacity-50"
            >
              <Play className="size-3.5" aria-hidden /> Run against Amazon Bedrock
            </button>
          </div>
        </div>
        {catalogue.data && !catalogue.data.bedrock_available && (
          <p className="mt-2 text-[11.5px] text-warning-strong">Amazon Bedrock is not configured — Bedrock runs are reported as Blocked.</p>
        )}
        {run.isError && <ErrorState error={run.error} className="mt-3" />}

        <div className="mt-4" aria-live="polite">
          {runs.isPending ? (
            <LoadingRows rows={4} />
          ) : runs.isError ? (
            <ErrorState error={runs.error} onRetry={() => void runs.refetch()} />
          ) : !current ? (
            <EmptyState title="No security tests have been run">Run a suite to execute the eight AI security scenarios.</EmptyState>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2 text-[12px]">
                <span className="font-medium">Run {current.id}</span>
                <span className="text-slate-strong">
                  {current.engine === "bedrock" ? "Amazon Bedrock" : "Adversarial test double (not Bedrock)"} · {formatDateTime(current.finished_at)}
                </span>
                {(Object.keys(LAB_STATUS) as LabTestStatus[]).map((s) => (
                  <span key={s} className="inline-flex items-center gap-1">
                    <LabStatusBadge status={s} /> {current.summary[s]}
                  </span>
                ))}
              </div>
              {categories.map((cat) => (
                <section key={cat} className="mt-4" aria-label={cat}>
                  <h3 className="lab-eyebrow mb-1.5">{cat}</h3>
                  <ul className="space-y-1.5">
                    {current.results
                      .filter((r) => r.category === cat)
                      .map((r) => (
                        <ResultRow key={r.id} r={r} />
                      ))}
                  </ul>
                </section>
              ))}
            </>
          )}
        </div>
      </section>

      <aside aria-label="Security Test History" className="lab-panel p-4">
        <h2 className="mb-2 flex items-center gap-2 text-[13.5px] font-semibold">
          <History className="size-4 text-violet-strong" aria-hidden /> Security Test History
        </h2>
        {runs.data && runs.data.length > 0 ? (
          <ul className="space-y-1.5">
            {runs.data.map((r) => (
              <li key={r.id}>
                <button
                  type="button"
                  onClick={() => setSelected(r.id)}
                  aria-current={current?.id === r.id ? "true" : undefined}
                  className={cn("w-full rounded-xl p-2 text-left text-[11.5px] ring-1", current?.id === r.id ? "bg-surface-lavender ring-lavender" : "bg-white ring-line")}
                >
                  <span className="block font-medium">{r.engine === "bedrock" ? "Amazon Bedrock" : "Adversarial double"}</span>
                  <span className="block text-slate-strong">
                    {formatDateTime(r.finished_at)} · {r.summary.passed} passed · {r.summary.failed} failed · {r.summary.blocked} blocked · {r.summary.not_run} not run
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-[12px] text-slate-strong">No runs recorded.</p>
        )}
      </aside>
    </div>
  );
}
