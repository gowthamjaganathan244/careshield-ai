"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Bot, ChevronDown, FileText, Loader2, MessageSquarePlus, ScanSearch } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { apiRequest, ApiError } from "@/lib/api/client";
import { useAnalyses, useCaseReviews } from "@/lib/api/hooks";
import { InvestigationState, ReviewDecision, type Annotation, type InvestigationDetail, type SecurityFinding } from "@/lib/api/schemas";
import { cn } from "@/lib/cn";
import { formatBytes, formatDateTime, humanise } from "@/lib/format";
import { Pill, ProvenanceBadge, SeverityBadge } from "@/components/ui/badges";
import { ErrorState } from "@/components/ui/QueryState";

function Card({ title, icon, children, className }: { title: string; icon?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section aria-label={title} className={cn("lab-panel p-4", className)}>
      <h2 className="mb-2 flex items-center gap-2 text-[13.5px] font-semibold tracking-tight">
        {icon}
        {title}
      </h2>
      {children}
    </section>
  );
}

export function SpecimenPanel({ detail }: { detail: InvestigationDetail }) {
  const inv = detail.investigation;
  const s = detail.specimen;
  return (
    <div className="flex flex-col gap-4">
      <Card title="Specimen" icon={<FileText className="size-4 text-clinical-strong" aria-hidden />}>
        {s ? (
          <>
            <p className="truncate text-[14px] font-semibold" title={s.filename}>
              {s.filename}
            </p>
            <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[12px]">
              <dt className="text-slate-strong">Type</dt>
              <dd>{s.content_type}</dd>
              <dt className="text-slate-strong">Size</dt>
              <dd>
                {formatBytes(s.size_bytes)} · {s.pages} page{s.pages === 1 ? "" : "s"}
              </dd>
              <dt className="text-slate-strong">Uploaded</dt>
              <dd>{formatDateTime(s.uploaded_at)}</dd>
              <dt className="text-slate-strong">Status</dt>
              <dd>{humanise(s.classification_status)}</dd>
              <dt className="text-slate-strong">Object</dt>
              <dd className="lab-mono break-all text-[11px]">{s.object_key}</dd>
            </dl>
            <ProvenanceBadge provenance={s.provenance} className="mt-2" />
          </>
        ) : (
          <p className="text-[12.5px] text-slate-strong">This investigation is not linked to a document.</p>
        )}
      </Card>
      <Card title="Investigation">
        <p className="lab-mono text-[13px] font-semibold text-violet-strong">{inv.id}</p>
        <p className="mt-0.5 text-[12.5px]">{inv.title}</p>
        <div className="mt-2 flex flex-wrap gap-1.5">
          <Pill>{humanise(inv.state)}</Pill>
          <Pill className="lab-mono uppercase">{inv.priority}</Pill>
          <ProvenanceBadge provenance={inv.provenance} />
        </div>
        <p className="mt-2 text-[11.5px] text-slate-strong">
          Owner {detail.owner_name} · opened {formatDateTime(inv.created_at)}
        </p>
      </Card>
      <Card title="Associated findings" icon={<ScanSearch className="size-4 text-violet-strong" aria-hidden />}>
        <ul className="space-y-2">
          {detail.findings.map((f) => (
            <li key={f.id} className="rounded-xl bg-porcelain/70 p-2.5 ring-1 ring-line">
              <p className="text-[12px] font-medium">{f.type}</p>
              <div className="mt-1 flex flex-wrap items-center gap-1.5">
                <SeverityBadge severity={f.provider_severity} prefix="Provider" />
                <ProvenanceBadge provenance={f.provenance} />
              </div>
            </li>
          ))}
        </ul>
      </Card>
      <Card title="Related evidence">
        <EvidenceList detail={detail} />
      </Card>
    </div>
  );
}

export function EvidenceList({ detail }: { detail: InvestigationDetail }) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <ul className="space-y-1.5">
      {detail.evidence.map((e) => (
        <li key={e.id} className="rounded-xl ring-1 ring-line">
          <button
            type="button"
            aria-expanded={open === e.id}
            onClick={() => setOpen(open === e.id ? null : e.id)}
            className="flex w-full items-center gap-2 px-2.5 py-2 text-left"
          >
            <span className="lab-mono text-[11px] font-semibold text-violet-strong">{e.id}</span>
            <span className="min-w-0 flex-1 truncate text-[12px]">{e.label}</span>
            <ChevronDown className={cn("size-3.5 transition-transform", open === e.id && "rotate-180")} aria-hidden />
          </button>
          {open === e.id && (
            <div className="border-t border-line px-2.5 py-2 text-[11.5px] text-slate-strong">
              <p>{e.summary}</p>
              <p className="lab-mono mt-1">
                {e.kind} → {e.target_id}
              </p>
              <ProvenanceBadge provenance={e.provenance} className="mt-1" />
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}

const DETECTION_HELP: Record<string, string> = {
  NAME: "A person's full name was detected by a Macie managed data identifier.",
  DATE_OF_BIRTH: "A date of birth was detected by a Macie managed data identifier.",
  ADDRESS: "A mailing address was detected by a Macie managed data identifier.",
  "CUSTOM:CSMED_IDENTIFIER": "The synthetic CSMED-###### custom data identifier matched near a configured keyword.",
};

export function FindingInspector({ findings, annotations, onFocus }: { findings: SecurityFinding[]; annotations: Annotation[]; onFocus: (a: Annotation) => void }) {
  const macie = findings.filter((f) => f.provider === "macie");
  return (
    <Card title="Macie finding" icon={<ScanSearch className="size-4 text-violet-strong" aria-hidden />}>
      {macie.length === 0 ? (
        <p className="text-[12.5px] text-slate-strong">No Macie findings are linked to this investigation.</p>
      ) : (
        macie.map((f) => (
          <div key={f.id} className="space-y-2">
            <p className="text-[12.5px] text-slate-strong">{f.description}</p>
            <ul className="space-y-1.5">
              {f.detections.map((d) => (
                <li key={d.type} className="rounded-xl bg-porcelain/70 p-2.5 ring-1 ring-line">
                  <p className="flex items-center justify-between text-[12px] font-medium">
                    <span className="lab-mono">{d.type}</span>
                    <span className="text-slate-strong">×{d.count}</span>
                  </p>
                  <p className="text-[11.5px] text-slate-strong">{DETECTION_HELP[d.type] ?? "Detected by Amazon Macie."}</p>
                  <p className="text-[11px] text-slate">
                    Macie location: {d.occurrences.map((o) => `p${o.page_number}${o.line_start ? ` l${o.line_start}` : ""}`).join(", ") || "not reported"}
                  </p>
                </li>
              ))}
            </ul>
          </div>
        ))
      )}
      {annotations.some((a) => a.basis === "demo_fixture_coordinates") && (
        <div className="mt-3">
          <p className="text-[11.5px] font-medium text-slate-strong">Examine field</p>
          <div className="mt-1 flex flex-wrap gap-1.5">
            {annotations
              .filter((a) => a.basis === "demo_fixture_coordinates")
              .map((a) => (
                <button key={a.id} type="button" onClick={() => onFocus(a)} className="rounded-full bg-white px-2.5 py-1 text-[11.5px] ring-1 ring-line hover:ring-lavender">
                  {a.label}
                </button>
              ))}
          </div>
        </div>
      )}
    </Card>
  );
}

export function AISummaryCard({ caseId }: { caseId: string }) {
  const analyses = useAnalyses(caseId);
  const latest = analyses.data?.[0];
  return (
    <Card title="Bedrock AI summary" icon={<Bot className="size-4 text-violet-strong" aria-hidden />}>
      {latest?.response ? (
        <>
          <p className="text-[12.5px]">{latest.response.incident_summary}</p>
          <p className="mt-1 text-[11px] text-slate-strong">
            {latest.engine} · human review: {latest.human_review.status}
          </p>
          <ProvenanceBadge provenance={latest.provenance} className="mt-1" />
        </>
      ) : (
        <p className="text-[12.5px] text-slate-strong">No AI analysis has been recorded for this investigation.</p>
      )}
      <Link href={`/ai-analyst?case=${caseId}`} className="mt-2 inline-flex text-[12.5px] font-medium text-violet-strong hover:underline">
        {latest ? "Open in AI Security Analyst →" : "Request a grounded analysis →"}
      </Link>
    </Card>
  );
}

export function ActionsCard({ caseId, state }: { caseId: string; state: InvestigationState }) {
  const qc = useQueryClient();
  const reviews = useCaseReviews(caseId);
  const [note, setNote] = useState("");
  const [next, setNext] = useState<InvestigationState | "">("");
  const [reason, setReason] = useState("");
  const addNote = useMutation({
    mutationFn: () => apiRequest(`/api/investigations/${caseId}/notes`, ReviewDecision, { method: "POST", body: { note } }),
    onSuccess: async () => {
      setNote("");
      await qc.invalidateQueries({ queryKey: ["investigations", caseId] });
    },
  });
  const setStatus = useMutation({
    mutationFn: () => apiRequest(`/api/investigations/${caseId}/status`, ReviewDecision, { method: "PATCH", body: { state: next, reason } }),
    onSuccess: async () => {
      setNext("");
      setReason("");
      await qc.invalidateQueries();
    },
  });
  const input = "w-full rounded-xl border border-line bg-white p-2 text-[12.5px] focus:border-lavender focus:outline-none focus:ring-2 focus:ring-lavender/40";
  return (
    <Card title="Review & actions" icon={<MessageSquarePlus className="size-4 text-violet-strong" aria-hidden />}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          addNote.mutate();
        }}
      >
        <label htmlFor="note" className="text-[11.5px] font-medium text-slate-strong">
          Investigation note
        </label>
        <textarea id="note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} rows={2} className={input} />
        <button type="submit" disabled={!note.trim() || addNote.isPending} className="mt-1.5 inline-flex items-center gap-1 rounded-full bg-white px-3 py-1.5 text-[12px] font-medium ring-1 ring-line hover:ring-line-strong disabled:opacity-50">
          {addNote.isPending && <Loader2 className="size-3 animate-spin" aria-hidden />} Add note
        </button>
        {addNote.isError && <ErrorState error={addNote.error} className="mt-2" />}
      </form>

      <form
        className="mt-3 border-t border-line pt-3"
        onSubmit={(e) => {
          e.preventDefault();
          setStatus.mutate();
        }}
      >
        <label htmlFor="next-state" className="text-[11.5px] font-medium text-slate-strong">
          Change status (currently {humanise(state)})
        </label>
        <select id="next-state" value={next} onChange={(e) => setNext(e.target.value as InvestigationState)} className={`${input} h-9`}>
          <option value="">Select…</option>
          {InvestigationState.options
            .filter((s) => s !== state)
            .map((s) => (
              <option key={s} value={s}>
                {humanise(s)}
              </option>
            ))}
        </select>
        <label htmlFor="reason" className="mt-1.5 block text-[11.5px] font-medium text-slate-strong">
          Reason (required)
        </label>
        <input id="reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} className={`${input} h-9`} />
        <button type="submit" disabled={!next || reason.trim().length < 3 || setStatus.isPending} className="mt-1.5 inline-flex items-center gap-1 rounded-full bg-violet-strong px-3 py-1.5 text-[12px] font-medium text-white disabled:opacity-50">
          {setStatus.isPending && <Loader2 className="size-3 animate-spin" aria-hidden />} Approve status change
        </button>
        {setStatus.isError && (
          <p role="alert" className="mt-1.5 text-[12px] text-critical-strong">
            {setStatus.error instanceof ApiError ? setStatus.error.message : "Status change failed."}
          </p>
        )}
      </form>

      {reviews.data && reviews.data.length > 0 && (
        <ul className="mt-3 space-y-1.5 border-t border-line pt-3">
          {reviews.data
            .slice(-4)
            .reverse()
            .map((r) => (
              <li key={r.id} className="text-[11.5px]">
                <span className="lab-mono text-slate-strong">{r.reviewer_id}</span> · {formatDateTime(r.created_at)}
                <p className="text-ink">{r.note}</p>
              </li>
            ))}
        </ul>
      )}
    </Card>
  );
}
