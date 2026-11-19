"use client";

import { useMutation } from "@tanstack/react-query";
import { CheckCircle2, CircleDashed, CircleX, Download, FileText, Loader2, Scale, ScrollText } from "lucide-react";
import { useState } from "react";
import { apiRequest } from "@/lib/api/client";
import { useAppMapping, useAudit, useInvestigations } from "@/lib/api/hooks";
import { ReportOut } from "@/lib/api/schemas";
import { cn } from "@/lib/cn";
import { formatDateTime, humanise } from "@/lib/format";
import { EmptyState, ErrorState, LoadingRows } from "@/components/ui/QueryState";
import { ReferralWorkflow } from "./ReferralWorkflow";

const RESULT = {
  success: { Icon: CheckCircle2, cls: "text-success-strong" },
  denied: { Icon: CircleX, cls: "text-critical-strong" },
  failure: { Icon: CircleDashed, cls: "text-warning-strong" },
} as const;
const field = "h-9 rounded-xl border border-line bg-white px-2 text-[12.5px] text-ink";

function AuditTrail() {
  const [action, setAction] = useState("");
  const [result, setResult] = useState("");
  const [actor, setActor] = useState("");
  const [caseId, setCaseId] = useState("");
  const audit = useAudit({ action, result, actor, case_id: caseId });
  return (
    <section aria-labelledby="audit-trail" className="lab-panel p-5">
      <h2 id="audit-trail" className="flex items-center gap-2 text-[16px] font-semibold tracking-tight">
        <ScrollText className="size-4 text-violet-strong" aria-hidden /> Audit trail
      </h2>
      <div className="mt-3 flex flex-wrap items-end gap-2" role="group" aria-label="Filter audit events">
        <label className="flex flex-col text-[11px] font-medium text-slate-strong">
          Action
          <select className={field} value={action} onChange={(e) => setAction(e.target.value)}>
            <option value="">All</option>
            {["document:", "referral:", "ai:", "case:", "classification:", "finding:", "report:"].map((a) => (
              <option key={a} value={a}>
                {a}*
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col text-[11px] font-medium text-slate-strong">
          Result
          <select className={field} value={result} onChange={(e) => setResult(e.target.value)}>
            <option value="">All</option>
            <option value="success">Success</option>
            <option value="denied">Denied</option>
            <option value="failure">Failure</option>
          </select>
        </label>
        <label className="flex flex-col text-[11px] font-medium text-slate-strong">
          Actor
          <input className={field} value={actor} onChange={(e) => setActor(e.target.value)} placeholder="e.g. u-specialist" />
        </label>
        <label className="flex flex-col text-[11px] font-medium text-slate-strong">
          Case
          <input className={field} value={caseId} onChange={(e) => setCaseId(e.target.value)} placeholder="CS-2026-…" />
        </label>
      </div>
      <div className="mt-3">
        {audit.isPending ? (
          <LoadingRows rows={4} />
        ) : audit.isError ? (
          <ErrorState error={audit.error} onRetry={() => void audit.refetch()} />
        ) : audit.data.items.length === 0 ? (
          <EmptyState title="No audit events match">Events appear as people and services act in the application.</EmptyState>
        ) : (
          <div className="-mx-2 max-h-[420px] overflow-auto">
            <table className="w-full min-w-[860px] border-separate border-spacing-0 text-left text-[12px]">
              <thead className="sticky top-0 bg-white">
                <tr className="text-[11px] uppercase tracking-wide text-slate-strong">
                  {["Time", "Actor", "Action", "Resource", "Result", "Source", "Case", "Correlation"].map((h) => (
                    <th key={h} scope="col" className="px-2 pb-2 font-semibold">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {audit.data.items.map((e) => {
                  const r = RESULT[e.result];
                  return (
                    <tr key={e.id}>
                      <td className="border-t border-line px-2 py-2 whitespace-nowrap">{formatDateTime(e.timestamp)}</td>
                      <td className="lab-mono border-t border-line px-2 py-2">{e.actor}</td>
                      <td className="lab-mono border-t border-line px-2 py-2">{e.action}</td>
                      <td className="lab-mono max-w-[180px] truncate border-t border-line px-2 py-2" title={e.resource}>
                        {e.resource}
                      </td>
                      <td className={cn("border-t border-line px-2 py-2", r.cls)}>
                        <span className="inline-flex items-center gap-1 font-medium">
                          <r.Icon className="size-3.5" aria-hidden /> {humanise(e.result)}
                        </span>
                      </td>
                      <td className="border-t border-line px-2 py-2">{e.source}</td>
                      <td className="lab-mono border-t border-line px-2 py-2">{e.case_id ?? "—"}</td>
                      <td className="lab-mono border-t border-line px-2 py-2 text-slate-strong">{e.correlation_id.slice(0, 18)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {audit.data && <p className="mt-2 text-[11.5px] text-slate">{audit.data.protection}</p>}
      </div>
    </section>
  );
}

function PrivacyMapping() {
  const m = useAppMapping();
  return (
    <section aria-labelledby="app-mapping" className="lab-panel p-5">
      <h2 id="app-mapping" className="flex items-center gap-2 text-[16px] font-semibold tracking-tight">
        <Scale className="size-4 text-violet-strong" aria-hidden /> Australian Privacy Principles — evidence mapping
      </h2>
      {m.isPending ? (
        <LoadingRows rows={3} />
      ) : m.isError ? (
        <ErrorState error={m.error} />
      ) : (
        <>
          <p className="mt-1 text-[12px] text-warning-strong">{m.data.disclaimer}</p>
          <div className="mt-3 grid gap-3 lg:grid-cols-3">
            {m.data.principles.map((p) => (
              <article key={p.principle} className="rounded-2xl bg-porcelain/70 p-4 ring-1 ring-line">
                <h3 className="text-[13.5px] font-semibold">{p.principle}</h3>
                <p className="mt-1">
                  <span className="rounded-full bg-white px-2 py-0.5 text-[11px] font-medium text-slate-strong ring-1 ring-line">Coverage: {humanise(p.coverage)}</span>
                </p>
                {(
                  [
                    ["Controls", p.controls],
                    ["Available evidence", p.evidence],
                    ["Limitations", p.limitations],
                  ] as const
                ).map(([label, items]) => (
                  <div key={label} className="mt-2">
                    <p className="lab-eyebrow">{label}</p>
                    <ul className="mt-0.5 list-disc space-y-0.5 pl-4 text-[12px] text-slate-strong">
                      {items.map((x) => (
                        <li key={x}>{x}</li>
                      ))}
                    </ul>
                  </div>
                ))}
                <p className="mt-2 text-[11.5px]">
                  <span className="font-medium">Review: </span>
                  {p.review}
                </p>
              </article>
            ))}
          </div>
        </>
      )}
    </section>
  );
}

function download(name: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

function Reports() {
  const cases = useInvestigations();
  const [caseId, setCaseId] = useState("CS-2026-0142");
  const gen = useMutation({ mutationFn: () => apiRequest(`/api/reports/${caseId}`, ReportOut, { method: "POST" }) });
  return (
    <section aria-labelledby="reports" className="lab-panel p-5">
      <h2 id="reports" className="flex items-center gap-2 text-[16px] font-semibold tracking-tight">
        <FileText className="size-4 text-violet-strong" aria-hidden /> Evidence reports
      </h2>
      <p className="text-[12.5px] text-slate-strong">Generated deterministically from stored investigation data; any AI summary is included only if human-approved and is labelled separately.</p>
      <div className="mt-3 flex flex-wrap items-end gap-2">
        <label className="flex flex-col text-[11px] font-medium text-slate-strong">
          Investigation
          <select className={field} value={caseId} onChange={(e) => setCaseId(e.target.value)}>
            {(cases.data?.items ?? []).map(({ investigation: c }) => (
              <option key={c.id} value={c.id}>
                {c.id}
              </option>
            ))}
          </select>
        </label>
        <button type="button" onClick={() => gen.mutate()} disabled={gen.isPending} className="inline-flex items-center gap-1.5 rounded-full bg-violet-strong px-3.5 py-2 text-[12.5px] font-medium text-white disabled:opacity-50">
          {gen.isPending && <Loader2 className="size-3.5 animate-spin" aria-hidden />} Generate redacted report
        </button>
      </div>
      {gen.isError && <ErrorState error={gen.error} className="mt-3" />}
      {gen.data && (
        <div className="mt-3" aria-live="polite">
          <div className="flex gap-2">
            <button type="button" onClick={() => download(`${caseId}-report.md`, gen.data.markdown, "text/markdown")} className="inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1.5 text-[12px] font-medium ring-1 ring-line">
              <Download className="size-3.5" aria-hidden /> Download Markdown
            </button>
            <button type="button" onClick={() => download(`${caseId}-report.json`, JSON.stringify(gen.data.report, null, 2), "application/json")} className="inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1.5 text-[12px] font-medium ring-1 ring-line">
              <Download className="size-3.5" aria-hidden /> Download JSON
            </button>
          </div>
          <pre aria-label="Report preview" className="lab-mono mt-2 max-h-80 overflow-auto rounded-2xl bg-porcelain/70 p-3 text-[11px] ring-1 ring-line whitespace-pre-wrap">
            {gen.data.markdown}
          </pre>
        </div>
      )}
    </section>
  );
}

export function AuditWorkspace() {
  return (
    <div className="flex flex-col gap-5">
      <ReferralWorkflow />
      <AuditTrail />
      <PrivacyMapping />
      <Reports />
    </div>
  );
}
