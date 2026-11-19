"use client";

import { ChevronLeft, ChevronRight, Info, Minus, Plus, ScanEye } from "lucide-react";
import { useCallback, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import type { Annotation, DocumentPreview, PreviewLine } from "@/lib/api/schemas";
import { cn } from "@/lib/cn";

export const LENS_RADIUS = 0.17; // fraction of page width

export type LensPoint = { x: number; y: number }; // normalised 0..1 on the page

/** Annotations whose box intersects the lens circle (normalised page coordinates, page aspect 1:1.414). */
export function annotationsUnderLens(annotations: Annotation[], lens: LensPoint, page: number, aspect = 1.414): Annotation[] {
  return annotations.filter((a) => {
    if (a.page !== page || a.basis !== "demo_fixture_coordinates" || a.x == null || a.y == null) return false;
    const w = a.w ?? 0;
    const h = a.h ?? 0;
    // Work in width-units so the circle stays round.
    const cx = Math.max(a.x, Math.min(lens.x, a.x + w));
    const cy = Math.max(a.y, Math.min(lens.y, a.y + h)) * aspect;
    const dx = lens.x - cx;
    const dy = lens.y * aspect - cy;
    return dx * dx + dy * dy <= LENS_RADIUS * LENS_RADIUS;
  });
}

const LINE_STYLE: Record<PreviewLine["kind"], string> = {
  heading: "text-[1.55cqw] font-semibold tracking-wide text-ink",
  title: "text-[3.1cqw] font-semibold tracking-tight text-ink",
  notice: "text-[1.35cqw] font-semibold uppercase tracking-wider text-critical-strong",
  label: "text-[1.75cqw] font-medium text-slate-strong",
  body: "text-[1.75cqw] text-ink/85",
};

function PageContent({ lines, annotations, revealed }: { lines: PreviewLine[]; annotations: Annotation[]; revealed: boolean }) {
  return (
    <>
      {lines.map((l, i) => (
        <p key={i} className={cn("absolute whitespace-nowrap leading-none", LINE_STYLE[l.kind])} style={{ left: `${l.x * 100}%`, top: `${l.y * 100}%` }}>
          {l.text}
        </p>
      ))}
      {annotations.map((a) =>
        a.x == null || a.y == null ? null : (
          <div
            key={a.id}
            className="absolute"
            style={{ left: `${a.x * 100}%`, top: `${(a.y - 0.008) * 100}%`, width: `${(a.w ?? 0.2) * 100}%`, height: `${(a.h ?? 0.03) * 100}%` }}
          >
            {revealed ? (
              <div className="flex h-full items-center gap-[0.8cqw] rounded-[0.8cqw] border border-violet/70 bg-surface-lavender/95 px-[0.8cqw] shadow-sm">
                <span className="lab-mono truncate text-[1.6cqw] font-semibold text-violet-strong">{a.masked_preview}</span>
                <span className="truncate text-[1.2cqw] font-medium uppercase tracking-wide text-slate-strong">{a.label}</span>
              </div>
            ) : (
              <div aria-hidden className="h-full rounded-[0.8cqw] bg-gradient-to-r from-line-strong/80 via-line/80 to-line-strong/70 blur-[0.15cqw]" />
            )}
          </div>
        ),
      )}
    </>
  );
}

export function PrivacyMicroscope({
  preview,
  annotations,
  lens,
  onLensChange,
}: {
  preview: DocumentPreview;
  annotations: Annotation[];
  lens: LensPoint;
  onLensChange: (p: LensPoint) => void;
}) {
  const pageRef = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1);
  const [page, setPage] = useState(1);
  const [dragging, setDragging] = useState(false);

  const pageAnnotations = useMemo(() => annotations.filter((a) => a.page === page), [annotations, page]);
  const under = useMemo(() => annotationsUnderLens(annotations, lens, page), [annotations, lens, page]);
  const lines = page === 1 ? preview.lines : [];

  const moveTo = useCallback(
    (clientX: number, clientY: number) => {
      const rect = pageRef.current?.getBoundingClientRect();
      if (!rect) return;
      onLensChange({
        x: Math.min(1, Math.max(0, (clientX - rect.left) / rect.width)),
        y: Math.min(1, Math.max(0, (clientY - rect.top) / rect.height)),
      });
    },
    [onLensChange],
  );

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
    setDragging(true);
    moveTo(e.clientX, e.clientY);
  };
  const onKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    const step = e.shiftKey ? 0.08 : 0.025;
    const d: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    const delta = d[e.key];
    if (!delta) return;
    e.preventDefault();
    onLensChange({ x: Math.min(1, Math.max(0, lens.x + delta[0])), y: Math.min(1, Math.max(0, lens.y + delta[1])) });
  };

  const clip = `circle(${LENS_RADIUS * 100}cqw at ${lens.x * 100}% ${lens.y * 100}%)`;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-warning-soft px-2.5 py-1 text-[11px] font-medium text-warning-strong">
          <Info className="size-3.5" aria-hidden /> Demonstration coordinates — not Macie-derived. Macie reports page/line locations only.
        </span>
        <div className="flex items-center gap-1" role="group" aria-label="Document controls">
          <button type="button" aria-label="Zoom out" disabled={zoom <= 0.75} onClick={() => setZoom((z) => Math.max(0.75, +(z - 0.25).toFixed(2)))} className="grid size-8 place-items-center rounded-full bg-white ring-1 ring-line disabled:opacity-40">
            <Minus className="size-3.5" aria-hidden />
          </button>
          <span className="lab-mono w-12 text-center text-[11.5px] text-slate-strong" aria-live="polite">
            {Math.round(zoom * 100)}%
          </span>
          <button type="button" aria-label="Zoom in" disabled={zoom >= 1.5} onClick={() => setZoom((z) => Math.min(1.5, +(z + 0.25).toFixed(2)))} className="grid size-8 place-items-center rounded-full bg-white ring-1 ring-line disabled:opacity-40">
            <Plus className="size-3.5" aria-hidden />
          </button>
          <span className="mx-1 h-5 w-px bg-line" aria-hidden />
          <button type="button" aria-label="Previous page" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className="grid size-8 place-items-center rounded-full bg-white ring-1 ring-line disabled:opacity-40">
            <ChevronLeft className="size-3.5" aria-hidden />
          </button>
          <span className="text-[11.5px] text-slate-strong">
            Page {page} of {preview.pages}
          </span>
          <button type="button" aria-label="Next page" disabled={page >= preview.pages} onClick={() => setPage((p) => p + 1)} className="grid size-8 place-items-center rounded-full bg-white ring-1 ring-line disabled:opacity-40">
            <ChevronRight className="size-3.5" aria-hidden />
          </button>
        </div>
      </div>

      <div className="overflow-auto rounded-2xl bg-gradient-to-b from-surface-blue/60 to-surface-lavender/50 p-4 ring-1 ring-line md:p-6">
        <div className="mx-auto transition-[width] duration-200 ease-[var(--ease-lab)]" style={{ width: `${Math.min(100, 86 * zoom)}%`, minWidth: 280 }}>
          <div
            ref={pageRef}
            data-testid="microscope-page"
            onPointerDown={onPointerDown}
            onPointerMove={(e) => dragging && moveTo(e.clientX, e.clientY)}
            onPointerUp={() => setDragging(false)}
            onPointerCancel={() => setDragging(false)}
            className={cn(
              "relative aspect-[1/1.414] w-full touch-none select-none overflow-hidden rounded-md bg-white shadow-[var(--shadow-lift)] ring-1 ring-line [container-type:inline-size]",
              dragging ? "cursor-grabbing" : "cursor-crosshair",
            )}
          >
            <PageContent lines={lines} annotations={pageAnnotations} revealed={false} />
            {/* Lens layer: same layout, revealed annotations, clipped to a circle */}
            <div aria-hidden className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle,rgba(243,239,251,0.65),rgba(255,255,255,0.95))]" style={{ clipPath: clip }}>
              <PageContent lines={lines} annotations={pageAnnotations} revealed />
            </div>
            <button
              type="button"
              aria-label="Examination lens. Use arrow keys to move; hold Shift for larger steps."
              aria-describedby="lens-readout"
              onKeyDown={onKey}
              className="absolute rounded-full border-2 border-violet/70 shadow-[0_0_0_6px_rgba(180,161,240,0.18),0_10px_30px_-10px_rgba(62,56,140,0.45)] transition-[left,top] duration-75 focus-visible:outline-offset-4"
              style={{
                width: `${LENS_RADIUS * 200}%`,
                aspectRatio: "1",
                left: `${(lens.x - LENS_RADIUS) * 100}%`,
                top: `calc(${lens.y * 100}% - ${LENS_RADIUS * 100}cqw)`,
              }}
            >
              <ScanEye className="absolute -right-1 -top-1 size-5 rounded-full bg-white p-0.5 text-violet-strong ring-1 ring-lavender" aria-hidden />
            </button>
          </div>
        </div>
      </div>

      <p id="lens-readout" aria-live="polite" className="min-h-5 text-[12px] text-slate-strong">
        {under.length === 0
          ? "No sensitive field under the lens. Move it over a redacted area to examine it."
          : `Under the lens: ${under.map((a) => `${a.label} (${a.detection_type}) ${a.masked_preview}`).join("; ")}`}
      </p>
    </div>
  );
}
