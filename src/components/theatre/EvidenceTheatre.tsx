"use client";

import { CalendarClock, FileLock2, KeyRound, ScanSearch, ShieldCheck, type LucideIcon } from "lucide-react";
import { useState } from "react";
import { useCaseAccess, useDocumentAnnotations, useInvestigation, usePreview, useTimeline } from "@/lib/api/hooks";
import type { Annotation } from "@/lib/api/schemas";
import { cn } from "@/lib/cn";
import { PageHeader } from "@/components/ui/PageHeader";
import { ErrorState, Skeleton } from "@/components/ui/QueryState";
import { IncidentReplay } from "./IncidentReplay";
import { AccessLens, ConsentLens, DecisionRow, EncryptionLens, EventsLens, GrantCard } from "./LensViews";
import { PrivacyMicroscope, type LensPoint } from "./PrivacyMicroscope";
import { AISummaryCard, ActionsCard, FindingInspector, SpecimenPanel } from "./SidePanels";

export type LensKey = "pii" | "access" | "encryption" | "consent" | "events";

export const LENSES: { key: LensKey; label: string; hint: string; Icon: LucideIcon }[] = [
  { key: "pii", label: "PII · Macie", hint: "Sensitive-data categories", Icon: ScanSearch },
  { key: "access", label: "Access · IAM", hint: "Grants, decisions, exposure trace", Icon: ShieldCheck },
  { key: "encryption", label: "Encryption", hint: "SSE-KMS and bucket controls", Icon: KeyRound },
  { key: "consent", label: "Consent", hint: "Referral grant and withdrawal", Icon: FileLock2 },
  { key: "events", label: "Events", hint: "Recorded chronology", Icon: CalendarClock },
];

function PageLevelFallback({ note, annotations }: { note: string; annotations: Annotation[] }) {
  return (
    <div className="rounded-2xl border border-dashed border-line-strong bg-porcelain/60 p-6 text-center">
      <ScanSearch className="mx-auto size-6 text-slate" aria-hidden />
      <p className="mt-2 text-[13.5px] font-medium">Document-level finding</p>
      <p className="mx-auto mt-1 max-w-md text-[12.5px] text-slate-strong">{note}</p>
      {annotations.length > 0 && (
        <ul className="mt-3 inline-flex flex-wrap justify-center gap-1.5">
          {annotations.map((a) => (
            <li key={a.id} className="rounded-full bg-white px-2.5 py-1 text-[11.5px] ring-1 ring-line">
              {a.label} · page {a.page} · {a.basis === "macie_page_level" ? "Macie page-level" : "demo"}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function EvidenceTheatre({ caseId }: { caseId: string }) {
  const detail = useInvestigation(caseId);
  const timeline = useTimeline(caseId);
  const specimenId = detail.data?.specimen?.id;
  const preview = usePreview(specimenId);
  const annotations = useDocumentAnnotations(specimenId);
  const access = useCaseAccess(caseId);
  const [lens, setLens] = useState<LensKey>("pii");
  const [point, setPoint] = useState<LensPoint>({ x: 0.42, y: 0.235 });
  const [replayIndex, setReplayIndex] = useState(0);

  if (detail.isPending) {
    return (
      <div className="grid gap-4 xl:grid-cols-[280px_1fr_340px]">
        <Skeleton className="h-[540px]" />
        <Skeleton className="h-[540px]" />
        <Skeleton className="h-[540px]" />
      </div>
    );
  }
  if (detail.isError) {
    return (
      <>
        <PageHeader eyebrow="03 · Evidence Theatre" title="Specimen Investigation" />
        <ErrorState error={detail.error} onRetry={() => void detail.refetch()} />
      </>
    );
  }
  const d = detail.data;
  const anns = annotations.data ?? [];
  const events = timeline.data?.events ?? [];
  const focus = (a: Annotation) => {
    setLens("pii");
    if (a.x != null && a.y != null) setPoint({ x: a.x + (a.w ?? 0) / 2, y: a.y + (a.h ?? 0) / 2 });
  };

  return (
    <div className="mx-auto flex max-w-[1760px] flex-col gap-4">
      <PageHeader eyebrow={`03 · Evidence Theatre · ${d.investigation.id}`} title="Specimen Investigation" subtitle={d.investigation.title} />

      <div className="grid gap-4 xl:grid-cols-[280px_minmax(0,1fr)_340px]">
        {/* Left — specimen & case context */}
        <div className="order-2 xl:order-1">
          <SpecimenPanel detail={d} />
        </div>

        {/* Centre — examination workspace */}
        <section aria-label="Examination workspace" className="lab-panel order-1 min-w-0 p-4 md:p-5 xl:order-2">
          <div role="tablist" aria-label="Examination lenses" className="mb-4 flex gap-1.5 overflow-x-auto rounded-2xl bg-porcelain p-1.5 ring-1 ring-line">
            {LENSES.map((l) => (
              <button
                key={l.key}
                role="tab"
                id={`lens-tab-${l.key}`}
                aria-selected={lens === l.key}
                aria-controls="lens-panel"
                title={l.hint}
                onClick={() => setLens(l.key)}
                onKeyDown={(e) => {
                  if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
                  const i = LENSES.findIndex((x) => x.key === lens);
                  const n = LENSES[(i + (e.key === "ArrowRight" ? 1 : LENSES.length - 1)) % LENSES.length]!;
                  setLens(n.key);
                  document.getElementById(`lens-tab-${n.key}`)?.focus();
                }}
                tabIndex={lens === l.key ? 0 : -1}
                className={cn(
                  "inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3 py-2 text-[12.5px] font-medium transition-colors duration-150",
                  lens === l.key ? "bg-white text-violet-strong shadow-sm ring-1 ring-lavender/50" : "text-slate-strong hover:text-ink",
                )}
              >
                <l.Icon className="size-4" aria-hidden />
                {l.label}
              </button>
            ))}
          </div>

          <div id="lens-panel" role="tabpanel" aria-labelledby={`lens-tab-${lens}`}>
            {lens === "pii" &&
              (!specimenId ? (
                <PageLevelFallback note="This investigation has no document specimen." annotations={[]} />
              ) : preview.isPending ? (
                <Skeleton className="aspect-[1/1.2] w-full" />
              ) : preview.isError ? (
                <ErrorState error={preview.error} />
              ) : preview.data.available ? (
                <PrivacyMicroscope preview={preview.data} annotations={anns} lens={point} onLensChange={setPoint} />
              ) : (
                <PageLevelFallback note={preview.data.note} annotations={anns} />
              ))}
            {lens === "access" && <AccessLens caseId={caseId} />}
            {lens === "encryption" && <EncryptionLens caseId={caseId} />}
            {lens === "consent" && <ConsentLens caseId={caseId} />}
            {lens === "events" && <EventsLens events={events} index={replayIndex} onSelect={setReplayIndex} />}
          </div>
        </section>

        {/* Right — contextual evidence */}
        <div className="order-3 flex flex-col gap-4">
          {(lens === "pii" || lens === "encryption") && <FindingInspector findings={d.findings} annotations={anns} onFocus={focus} />}
          {(lens === "access" || lens === "consent") && (
            <section aria-label="Verified access" className="lab-panel p-4">
              <h2 className="mb-2 text-[13.5px] font-semibold">Verified access</h2>
              {access.data ? (
                <div className="space-y-2">
                  {access.data.grants.map((g) => (
                    <GrantCard key={g.id} g={g} />
                  ))}
                  <ul className="space-y-1.5">
                    {access.data.decisions.slice(-3).map((x) => (
                      <DecisionRow key={x.id} d={x} />
                    ))}
                  </ul>
                  {access.data.grants.length === 0 && access.data.decisions.length === 0 && (
                    <p className="text-[12.5px] text-slate-strong">No grants or decisions recorded.</p>
                  )}
                </div>
              ) : (
                <Skeleton className="h-32" />
              )}
            </section>
          )}
          {lens === "events" && events[replayIndex] && (
            <section aria-label="Selected event" className="lab-panel p-4 text-[12.5px]">
              <h2 className="mb-1 text-[13.5px] font-semibold">Selected event</h2>
              <p className="font-medium">{events[replayIndex].summary}</p>
              <p className="lab-mono mt-1 text-[11px] text-slate-strong">{events[replayIndex].id}</p>
            </section>
          )}
          <AISummaryCard caseId={caseId} />
          <ActionsCard caseId={caseId} state={d.investigation.state} />
        </div>
      </div>

      {timeline.data ? (
        <IncidentReplay timeline={timeline.data} index={Math.min(replayIndex, Math.max(0, events.length - 1))} onIndexChange={setReplayIndex} scenario={d.investigation.scenario} />
      ) : timeline.isError ? (
        <ErrorState error={timeline.error} />
      ) : (
        <Skeleton className="h-48" />
      )}
    </div>
  );
}
