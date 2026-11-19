"use client";

import { useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, CircleAlert, FileUp, Loader2, ShieldCheck } from "lucide-react";
import { useId, useRef, useState } from "react";
import { ApiError } from "@/lib/api/client";
import { useEnvironment, useUploadPolicy } from "@/lib/api/hooks";
import type { Specimen } from "@/lib/api/schemas";
import { cn } from "@/lib/cn";
import { precheckFile, uploadSpecimen, type UploadStage } from "@/lib/upload";

const STAGES: { key: UploadStage; label: string }[] = [
  { key: "authorising", label: "Authorising upload" },
  { key: "uploading", label: "Uploading to private intake" },
  { key: "verifying", label: "Verifying stored object" },
];

type State =
  | { kind: "idle" }
  | { kind: "busy"; stage: UploadStage; name: string }
  | { kind: "done"; specimen: Specimen }
  | { kind: "error"; message: string; correlationId?: string };

export function SpecimenDock({ onUploaded }: { onUploaded?: (s: Specimen) => void }) {
  const inputId = useId();
  const input = useRef<HTMLInputElement>(null);
  const qc = useQueryClient();
  const env = useEnvironment();
  const policy = useUploadPolicy();
  const [state, setState] = useState<State>({ kind: "idle" });
  const [drag, setDrag] = useState(false);
  const maxBytes = policy.data?.max_bytes ?? 10 * 1024 * 1024;
  const forbidden = policy.error instanceof ApiError && policy.error.status === 403;

  async function handle(file: File | undefined) {
    if (!file) return;
    const problem = precheckFile(file, maxBytes);
    if (problem) return setState({ kind: "error", message: problem });
    setState({ kind: "busy", stage: "authorising", name: file.name });
    try {
      const spec = await uploadSpecimen(file, (stage) => setState({ kind: "busy", stage, name: file.name }));
      setState({ kind: "done", specimen: spec });
      await qc.invalidateQueries({ queryKey: ["documents"] });
      onUploaded?.(spec);
    } catch (e) {
      const err = e instanceof ApiError ? e : null;
      setState({ kind: "error", message: err?.message ?? "Upload failed.", correlationId: err?.correlationId });
    } finally {
      if (input.current) input.current.value = "";
    }
  }

  const busy = state.kind === "busy";
  return (
    <section aria-labelledby="specimen-dock" className="lab-panel p-5">
      <div className="mb-3 flex items-start justify-between gap-3">
        <div>
          <h2 id="specimen-dock" className="text-[16px] font-semibold tracking-tight">
            Specimen Dock
          </h2>
          <p className="text-[12.5px] text-slate-strong">Controlled intake for synthetic documents only.</p>
        </div>
        <span className="inline-flex items-center gap-1 rounded-full bg-surface-blue px-2 py-0.5 text-[11px] font-medium text-clinical-strong">
          <ShieldCheck className="size-3.5" aria-hidden />
          {env.data?.synthetic ? "Local intake (not S3)" : "Private S3 · SSE-KMS"}
        </span>
      </div>

      <label
        htmlFor={inputId}
        onDragOver={(e) => {
          e.preventDefault();
          setDrag(true);
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          if (!busy && !forbidden) void handle(e.dataTransfer.files[0]);
        }}
        className={cn(
          "flex cursor-pointer flex-col items-center gap-2 rounded-2xl border border-dashed px-4 py-7 text-center transition-colors duration-150",
          drag ? "border-violet bg-surface-lavender" : "border-line-strong bg-porcelain/60 hover:bg-surface-blue/50",
          (busy || forbidden) && "pointer-events-none opacity-60",
        )}
      >
        <span className="grid size-11 place-items-center rounded-2xl bg-white text-violet-strong ring-1 ring-line">
          <FileUp className="size-5" strokeWidth={1.6} aria-hidden />
        </span>
        <span className="text-[13px] font-medium">{forbidden ? "Your role cannot upload documents" : "Drop a file or choose one"}</span>
        <span className="text-[11.5px] text-slate-strong">
          PDF, DOCX, CSV, JSON or TXT · up to {Math.round(maxBytes / 1024 / 1024)} MB · images are not accepted (Macie does not OCR)
        </span>
        <input
          ref={input}
          id={inputId}
          type="file"
          className="sr-only"
          accept=".pdf,.docx,.csv,.json,.txt"
          disabled={busy || forbidden}
          onChange={(e) => void handle(e.target.files?.[0])}
          aria-describedby={`${inputId}-status`}
        />
      </label>

      <div id={`${inputId}-status`} aria-live="polite" className="mt-3 min-h-6">
        {state.kind === "busy" && (
          <ol className="space-y-1.5">
            {STAGES.map((s) => {
              const idx = STAGES.findIndex((x) => x.key === state.stage);
              const mine = STAGES.findIndex((x) => x.key === s.key);
              return (
                <li key={s.key} className="flex items-center gap-2 text-[12.5px]">
                  {mine < idx ? (
                    <CheckCircle2 className="size-4 text-success-strong" aria-hidden />
                  ) : mine === idx ? (
                    <Loader2 className="size-4 animate-spin text-violet-strong" aria-hidden />
                  ) : (
                    <span className="size-4 rounded-full ring-1 ring-line-strong" aria-hidden />
                  )}
                  <span className={mine <= idx ? "text-ink" : "text-slate"}>{s.label}</span>
                </li>
              );
            })}
          </ol>
        )}
        {state.kind === "done" && (
          <p className="flex items-center gap-2 text-[12.5px] text-success-strong">
            <CheckCircle2 className="size-4" aria-hidden />
            {state.specimen.filename} stored and verified. Status: not scanned — request a classification job to analyse it.
          </p>
        )}
        {state.kind === "error" && (
          <p role="alert" className="flex items-start gap-2 text-[12.5px] text-critical-strong">
            <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>
              {state.message}
              {state.correlationId && <span className="lab-mono ml-1 text-slate">({state.correlationId})</span>}
            </span>
          </p>
        )}
      </div>
    </section>
  );
}
