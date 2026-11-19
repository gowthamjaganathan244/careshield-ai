"use client";

import { AlertTriangle, CheckCircle2, CircleHelp, ShieldAlert, UserCheck } from "lucide-react";
import type { AnalysisRecord } from "@/lib/api/schemas";
import { cn } from "@/lib/cn";
import { formatDateTime } from "@/lib/format";
import { ProvenanceBadge } from "@/components/ui/badges";

const STATUS: Record<AnalysisRecord["status"], { label: string; cls: string; Icon: typeof CheckCircle2 }> = {
  completed: { label: "Grounded analysis", cls: "bg-success-soft text-success-strong", Icon: CheckCircle2 },
  insufficient_evidence: { label: "Insufficient evidence", cls: "bg-warning-soft text-warning-strong", Icon: CircleHelp },
  blocked_by_guardrail: { label: "Blocked by guardrail", cls: "bg-critical-soft text-critical-strong", Icon: ShieldAlert },
  failed_validation: { label: "Rejected by output validation", cls: "bg-critical-soft text-critical-strong", Icon: AlertTriangle },
  unavailable: { label: "AI unavailable", cls: "bg-porcelain text-slate-strong", Icon: AlertTriangle },
};

export function EvidenceChip({ id, onSelect }: { id: string; onSelect?: (id: string) => void }) {
  return (
    <button
      type="button"
      onClick={() => onSelect?.(id)}
      className="lab-mono rounded-md bg-surface-lavender px-1.5 py-0.5 text-[10.5px] font-semibold text-violet-strong ring-1 ring-lavender/40 hover:ring-violet"
      aria-label={`Evidence ${id}`}
    >
      {id}
    </button>
  );
}

/** Structured, cited AI response. Human review is always required before acting. */
export function AnalysisCard({ a, onCite }: { a: AnalysisRecord; onCite?: (id: string) => void }) {
  const s = STATUS[a.status];
  const r = a.response;
  return (
    <article aria-label="AI analysis" className="rounded-2xl border border-line bg-white p-4 shadow-[var(--shadow-panel)] motion-safe:animate-[fadein_200ms_ease-out]">
      <header className="flex flex-wrap items-center gap-2">
        <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11.5px] font-medium", s.cls)}>
          <s.Icon className="size-3.5" aria-hidden /> {s.label}
        </span>
        <ProvenanceBadge provenance={a.provenance} />
        <span className="text-[11px] text-slate-strong">
          {a.engine} · {formatDateTime(a.created_at)}
        </span>
      </header>
      <p className="mt-2 text-[12px] text-slate-strong">
        <span className="font-medium text-ink">Question (redacted):</span> {a.question_redacted}
      </p>
      {r ? (
        <div className="mt-3 space-y-3 text-[13px]">
          <p className="leading-relaxed">{r.incident_summary}</p>
          {r.verified_observations.length > 0 && (
            <section>
              <h3 className="lab-eyebrow">Verified observations</h3>
              <ul className="mt-1 space-y-1.5">
                {r.verified_observations.map((o, i) => (
                  <li key={i} className="flex flex-wrap items-start gap-1.5">
                    <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-success-strong" aria-hidden />
                    <span className="min-w-0 flex-1">{o.statement}</span>
                    {o.evidence_ids.map((id) => (
                      <EvidenceChip key={id} id={id} onSelect={onCite} />
                    ))}
                  </li>
                ))}
              </ul>
            </section>
          )}
          {r.potential_risks.length > 0 && (
            <section>
              <h3 className="lab-eyebrow">Potential risks (not confirmed)</h3>
              <ul className="mt-1 list-disc space-y-0.5 pl-5 text-slate-strong">
                {r.potential_risks.map((x, i) => (
                  <li key={i}>{x}</li>
                ))}
              </ul>
            </section>
          )}
          {r.unknowns.length > 0 && (
            <section>
              <h3 className="lab-eyebrow">Unknowns / missing evidence</h3>
              <ul className="mt-1 list-disc space-y-0.5 pl-5 text-slate-strong">
                {r.unknowns.map((x, i) => (
                  <li key={i}>{x}</li>
                ))}
              </ul>
            </section>
          )}
          {r.recommended_actions.length > 0 && (
            <section>
              <h3 className="lab-eyebrow">Recommended actions</h3>
              <ul className="mt-1 space-y-1">
                {r.recommended_actions.map((x, i) => (
                  <li key={i} className="flex items-start gap-1.5">
                    <UserCheck className="mt-0.5 size-3.5 shrink-0 text-violet-strong" aria-hidden />
                    <span>
                      {x.action} <span className="text-[11px] text-slate-strong">· requires human approval</span>
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      ) : (
        <p className="mt-3 text-[12.5px] text-slate-strong">
          No response is shown.{" "}
          {a.validation?.errors.length ? `Validation: ${a.validation.errors.join("; ")}.` : "The model output was not accepted."}
        </p>
      )}
    </article>
  );
}
