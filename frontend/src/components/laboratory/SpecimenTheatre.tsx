"use client";

import { ChevronLeft, ChevronRight, FileImage, FileSpreadsheet, FileText, Microscope, ScanSearch } from "lucide-react";
import Link from "next/link";
import { useRef } from "react";
import type { SpecimenSummary } from "@/lib/api/schemas";
import { useDocuments } from "@/lib/api/hooks";
import { cn } from "@/lib/cn";
import { formatBytes, humanise } from "@/lib/format";
import { Pill, ProvenanceBadge, SeverityBadge } from "@/components/ui/badges";
import { EmptyState, ErrorState, Skeleton } from "@/components/ui/QueryState";

function FileIcon({ contentType, className }: { contentType: string; className?: string }) {
  if (contentType.startsWith("image/")) return <FileImage className={className} strokeWidth={1.6} aria-hidden />;
  if (contentType.includes("csv") || contentType.includes("sheet"))
    return <FileSpreadsheet className={className} strokeWidth={1.6} aria-hidden />;
  return <FileText className={className} strokeWidth={1.6} aria-hidden />;
}

const STATUS_TONE: Record<string, string> = {
  classified: "text-violet-strong",
  no_findings: "text-success-strong",
  unsupported: "text-warning-strong",
  failed: "text-critical-strong",
};

function findingLabel(item: SpecimenSummary): string {
  if (item.finding_count === null) return "Findings restricted";
  const status = item.specimen.classification_status;
  if (status !== "classified" && status !== "no_findings") return "No results yet";
  return `${item.finding_count} finding${item.finding_count === 1 ? "" : "s"}`;
}

export function SpecimenCard({ item, index }: { item: SpecimenSummary; index: number }) {
  const s = item.specimen;
  const ext = s.filename.split(".").pop()?.toUpperCase() ?? "FILE";
  const href = item.investigation_id ? `/investigations/${item.investigation_id}` : `/discovery?specimen=${s.id}`;
  return (
    <Link
      href={href}
      aria-label={`${s.filename}: ${humanise(s.classification_status)}${item.investigation_id ? `, investigation ${item.investigation_id}` : ""}`}
      className={cn(
        "group relative flex w-[232px] shrink-0 snap-start flex-col rounded-[22px] border border-line bg-white p-4",
        "shadow-[var(--shadow-panel)] transition duration-200 ease-[var(--ease-lab)] hover:-translate-y-1 hover:shadow-[var(--shadow-lift)]",
      )}
      style={{ zIndex: 10 - index }}
    >
      {/* Layered paper edges behind the card */}
      <span aria-hidden className="absolute inset-x-3 -bottom-1.5 -z-10 h-4 rounded-b-[18px] border border-line bg-surface-blue/70" />
      <span aria-hidden className="absolute inset-x-6 -bottom-3 -z-20 h-4 rounded-b-[16px] border border-line bg-surface-lavender/70" />

      <div className="flex items-start justify-between">
        <span className="grid size-11 place-items-center rounded-2xl bg-gradient-to-br from-surface-blue to-surface-lavender text-clinical-strong">
          <FileIcon contentType={s.content_type} className="size-5" />
        </span>
        <Pill className="lab-mono">{ext}</Pill>
      </div>

      {/* Miniature redacted document preview */}
      <div aria-hidden className="mt-4 space-y-1.5 rounded-xl bg-porcelain p-3 ring-1 ring-line/70">
        <div className="h-1.5 w-1/2 rounded-full bg-line-strong" />
        <div className="h-1.5 w-5/6 rounded-full bg-line" />
        <div className="h-1.5 w-2/3 rounded-full bg-lavender/50" />
        <div className="h-1.5 w-3/4 rounded-full bg-line" />
        <div className="h-1.5 w-1/3 rounded-full bg-cyan/50" />
      </div>

      <p className="mt-3 truncate text-[14px] font-semibold text-ink" title={s.filename}>
        {s.filename}
      </p>
      <p className="text-[11.5px] text-slate-strong">
        {formatBytes(s.size_bytes)} · {s.pages} page{s.pages === 1 ? "" : "s"}
      </p>

      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        <span className={cn("text-[12px] font-medium", STATUS_TONE[s.classification_status] ?? "text-slate-strong")}>
          {humanise(s.classification_status)}
        </span>
        {item.highest_severity && <SeverityBadge severity={item.highest_severity} />}
      </div>
      <div className="mt-2 flex items-center justify-between border-t border-line/70 pt-2 text-[11.5px] text-slate-strong">
        <span className="inline-flex items-center gap-1">
          <ScanSearch className="size-3.5" aria-hidden />
          {findingLabel(item)}
        </span>
        {item.investigation_id ? (
          <span className="lab-mono inline-flex items-center gap-1 text-violet-strong">
            <Microscope className="size-3.5" aria-hidden />
            {item.investigation_id.replace("CS-2026-", "#")}
          </span>
        ) : (
          <span>No case</span>
        )}
      </div>
      <ProvenanceBadge provenance={s.provenance} className="mt-2 self-start" />
    </Link>
  );
}

export function SpecimenTheatre() {
  const docs = useDocuments();
  const scroller = useRef<HTMLDivElement>(null);
  const scroll = (dir: 1 | -1) => scroller.current?.scrollBy({ left: dir * 260, behavior: "smooth" });

  return (
    <section aria-labelledby="specimen-theatre" className="lab-panel overflow-hidden p-5">
      <div className="mb-4 flex items-center justify-between gap-3">
        <div>
          <h2 id="specimen-theatre" className="text-[16px] font-semibold tracking-tight">
            Specimen Theatre
          </h2>
          <p className="text-[12.5px] text-slate-strong">Synthetic documents under examination. Select a specimen to open its investigation.</p>
        </div>
        <div className="flex gap-1.5">
          <button type="button" onClick={() => scroll(-1)} aria-label="Scroll specimens left" className="grid size-8 place-items-center rounded-full bg-white ring-1 ring-line hover:ring-line-strong">
            <ChevronLeft className="size-4" aria-hidden />
          </button>
          <button type="button" onClick={() => scroll(1)} aria-label="Scroll specimens right" className="grid size-8 place-items-center rounded-full bg-white ring-1 ring-line hover:ring-line-strong">
            <ChevronRight className="size-4" aria-hidden />
          </button>
        </div>
      </div>
      {docs.isPending ? (
        <div className="flex gap-4">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-[330px] w-[232px] shrink-0 rounded-[22px]" />
          ))}
        </div>
      ) : docs.isError ? (
        <ErrorState error={docs.error} onRetry={() => void docs.refetch()} />
      ) : docs.data.items.length === 0 ? (
        <EmptyState title="No specimens yet">Upload a synthetic document in Privacy Discovery.</EmptyState>
      ) : (
        <div ref={scroller} className="-mx-1 flex snap-x snap-mandatory gap-4 overflow-x-auto px-1 pb-5 pt-1 [scrollbar-width:thin]" role="list">
          {docs.data.items.map((item, i) => (
            <div role="listitem" key={item.specimen.id}>
              <SpecimenCard item={item} index={i} />
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
