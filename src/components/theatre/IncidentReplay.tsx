"use client";

import { AlertTriangle, CircleDashed, Pause, Play, SkipBack, SkipForward } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import type { SecurityEvent, Timeline } from "@/lib/api/schemas";
import { cn } from "@/lib/cn";
import { formatDateTime, formatTime } from "@/lib/format";
import { EVENT_SOURCE } from "@/components/laboratory/RecentEvents";
import { ProvenanceBadge } from "@/components/ui/badges";

/** Stages the flagship workflow is expected to record; missing ones are shown, never invented. */
export const EXPECTED_STAGES: { type: string; label: string }[] = [
  { type: "document.uploaded", label: "File uploaded" },
  { type: "classification.requested", label: "Classification requested" },
  { type: "classification_job.started", label: "Classification job started" },
  { type: "finding.published", label: "Macie finding published" },
  { type: "investigation.created", label: "Investigation created" },
  { type: "access.evaluated", label: "Access evaluated" },
  { type: "ai.analysis_generated", label: "AI analysis generated" },
  { type: "review.note_added", label: "Administrator review" },
];

/** Referral-scenario stages (Consent & Secure Referral). */
export const REFERRAL_STAGES: { type: string; label: string }[] = [
  { type: "referral.created", label: "Referral created" },
  { type: "access.granted", label: "Access granted" },
  { type: "access.evaluated", label: "Authorised access" },
  { type: "access.withdrawn", label: "Access withdrawn" },
  { type: "access.denied", label: "Subsequent access denied" },
  { type: "ai.analysis_generated", label: "AI investigation" },
  { type: "review.note_added", label: "Administrator review" },
];

export function missingStages(events: SecurityEvent[], scenario?: string | null): string[] {
  const seen = new Set(events.map((e) => e.type));
  const stages = scenario === "consent_secure_referral" ? [...EXPECTED_STAGES.slice(0, 5), ...REFERRAL_STAGES] : EXPECTED_STAGES;
  const unique = stages.filter((s, i) => stages.findIndex((x) => x.type === s.type) === i);
  return unique.filter((s) => !seen.has(s.type)).map((s) => s.label);
}

export function IncidentReplay({
  timeline,
  index,
  onIndexChange,
  scenario,
}: {
  timeline: Timeline;
  index: number;
  onIndexChange: (i: number) => void;
  scenario?: string | null;
}) {
  const events = timeline.events;
  const [playing, setPlaying] = useState(false);
  const last = events.length - 1;
  const current = events[Math.min(index, last)];
  const missing = useMemo(() => missingStages(events, scenario), [events, scenario]);

  // Playback stops automatically at the last recorded event.
  const isPlaying = playing && index < last;

  useEffect(() => {
    if (!isPlaying) return;
    const t = window.setTimeout(() => onIndexChange(index + 1), 1400);
    return () => window.clearTimeout(t);
  }, [isPlaying, index, onIndexChange]);

  if (events.length === 0) {
    return (
      <section aria-labelledby="incident-replay" className="lab-panel p-5">
        <h2 id="incident-replay" className="text-[16px] font-semibold">
          Incident Replay
        </h2>
        <p className="mt-2 text-[12.5px] text-slate-strong">No events have been recorded for this investigation.</p>
      </section>
    );
  }

  const src = current ? (EVENT_SOURCE[current.source] ?? EVENT_SOURCE.application!) : EVENT_SOURCE.application!;
  return (
    <section aria-labelledby="incident-replay" className="lab-panel p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="incident-replay" className="text-[16px] font-semibold tracking-tight">
            Incident Replay
          </h2>
          <p className="text-[12px] text-slate-strong">
            {events.length} recorded events, ordered by source event time. Replay shows only what was recorded.
          </p>
        </div>
        <div className="flex items-center gap-1.5" role="group" aria-label="Replay controls">
          <button type="button" aria-label="Step backward" disabled={index <= 0} onClick={() => onIndexChange(index - 1)} className="grid size-9 place-items-center rounded-full bg-white ring-1 ring-line disabled:opacity-40">
            <SkipBack className="size-4" aria-hidden />
          </button>
          <button
            type="button"
            aria-label={isPlaying ? "Pause replay" : "Play replay"}
            onClick={() => {
              if (isPlaying) return setPlaying(false);
              if (index >= last) onIndexChange(0);
              setPlaying(true);
            }}
            className="grid size-10 place-items-center rounded-full bg-violet-strong text-white shadow-sm"
          >
            {isPlaying ? <Pause className="size-4" aria-hidden /> : <Play className="size-4" aria-hidden />}
          </button>
          <button type="button" aria-label="Step forward" disabled={index >= last} onClick={() => onIndexChange(index + 1)} className="grid size-9 place-items-center rounded-full bg-white ring-1 ring-line disabled:opacity-40">
            <SkipForward className="size-4" aria-hidden />
          </button>
        </div>
      </div>

      {/* Track */}
      <div className="relative mt-5 px-2">
        <div className="absolute left-2 right-2 top-[11px] h-0.5 rounded bg-line" aria-hidden />
        <div
          className="absolute left-2 top-[11px] h-0.5 rounded bg-gradient-to-r from-lavender to-violet transition-[width] duration-200"
          style={{ width: `calc(${last === 0 ? 100 : (index / last) * 100}% - ${last === 0 ? 16 : (index / last) * 16}px)` }}
          aria-hidden
        />
        <ol className="relative flex justify-between">
          {events.map((e, i) => {
            const s = EVENT_SOURCE[e.source] ?? EVENT_SOURCE.application!;
            return (
              <li key={e.id} className="flex w-0 flex-1 flex-col items-center first:items-start last:items-end">
                <button
                  type="button"
                  onClick={() => onIndexChange(i)}
                  aria-label={`Event ${i + 1}: ${e.summary}`}
                  aria-current={i === index ? "step" : undefined}
                  className={cn(
                    "grid size-6 place-items-center rounded-full border-2 bg-white transition-transform duration-150",
                    i <= index ? "border-violet" : "border-line-strong",
                    i === index && "scale-125 shadow-[0_0_0_4px_rgba(180,161,240,0.25)]",
                  )}
                >
                  <s.Icon className={cn("size-3", i <= index ? "text-violet-strong" : "text-slate")} aria-hidden />
                </button>
                <span className="lab-mono mt-1.5 hidden text-[10px] text-slate-strong md:block">{formatTime(e.occurred_at)}</span>
              </li>
            );
          })}
        </ol>
        <label className="sr-only" htmlFor="replay-scrub">
          Scrub timeline
        </label>
        <input
          id="replay-scrub"
          type="range"
          min={0}
          max={last}
          value={index}
          onChange={(e) => onIndexChange(Number(e.target.value))}
          className="mt-3 w-full accent-[#5d4bc4]"
          aria-valuetext={current ? `${index + 1} of ${events.length}: ${current.summary}` : undefined}
        />
      </div>

      {current && (
        <div aria-live="polite" className="mt-3 grid gap-3 rounded-2xl bg-porcelain/70 p-4 ring-1 ring-line md:grid-cols-[1fr_auto]">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-strong">
              Step {index + 1} of {events.length} · {src.label}
            </p>
            <p className="mt-1 text-[14px] font-semibold">{current.summary}</p>
            <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[12px]">
              <dt className="text-slate-strong">Source event time</dt>
              <dd>
                <time dateTime={current.occurred_at}>{formatDateTime(current.occurred_at)}</time>
              </dd>
              <dt className="text-slate-strong">Recorded by CareShield</dt>
              <dd>
                <time dateTime={current.ingested_at ?? undefined}>{formatDateTime(current.ingested_at)}</time>
              </dd>
              <dt className="text-slate-strong">Event type</dt>
              <dd className="lab-mono">{current.type}</dd>
              <dt className="text-slate-strong">Correlation</dt>
              <dd className="lab-mono">{current.correlation_id}</dd>
              {current.actor && (
                <>
                  <dt className="text-slate-strong">Actor</dt>
                  <dd className="lab-mono">{current.actor}</dd>
                </>
              )}
              {current.evidence_ids.length > 0 && (
                <>
                  <dt className="text-slate-strong">Evidence</dt>
                  <dd className="lab-mono">{current.evidence_ids.join(", ")}</dd>
                </>
              )}
            </dl>
          </div>
          <ProvenanceBadge provenance={current.provenance} className="self-start" />
        </div>
      )}

      <div className="mt-3 flex flex-col gap-2 text-[12px]">
        {timeline.out_of_order_ingestion.length > 0 && (
          <p className="flex items-start gap-2 text-warning-strong">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
            Some events were recorded in a different order from when they occurred ({timeline.out_of_order_ingestion.join(", ")}). Replay
            uses source event time.
          </p>
        )}
        {missing.length > 0 && (
          <p className="flex items-start gap-2 text-slate-strong">
            <CircleDashed className="mt-0.5 size-4 shrink-0" aria-hidden />
            Not recorded for this case: {missing.join(", ")}.
          </p>
        )}
      </div>
    </section>
  );
}
