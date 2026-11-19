"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CircleAlert, CircleCheck, CircleDashed, CircleSlash, Loader2, Play, RefreshCw, Settings2 } from "lucide-react";
import { useState } from "react";
import { apiRequest, ApiError } from "@/lib/api/client";
import { useDocuments, useJobs } from "@/lib/api/hooks";
import { ClassificationJob, JobRefresh, type JobStatus } from "@/lib/api/schemas";
import { formatDateTime, humanise } from "@/lib/format";
import { ProvenanceBadge } from "@/components/ui/badges";
import { EmptyState, ErrorState, LoadingRows } from "@/components/ui/QueryState";

const JOB_STATUS: Record<JobStatus, { label: string; Icon: typeof CircleCheck; cls: string }> = {
  pending: { label: "Pending", Icon: CircleDashed, cls: "text-slate-strong" },
  running: { label: "Running", Icon: Loader2, cls: "text-clinical-strong" },
  complete: { label: "Complete", Icon: CircleCheck, cls: "text-success-strong" },
  failed: { label: "Failed", Icon: CircleAlert, cls: "text-critical-strong" },
  cancelled: { label: "Cancelled", Icon: CircleSlash, cls: "text-slate-strong" },
};

export function JobStatusLabel({ status }: { status: JobStatus }) {
  const s = JOB_STATUS[status];
  return (
    <span className={`inline-flex items-center gap-1 text-[12px] font-medium ${s.cls}`}>
      <s.Icon className={`size-3.5 ${status === "running" ? "animate-spin" : ""}`} aria-hidden />
      {s.label}
    </span>
  );
}

export function SetupRequired({ message }: { message: string }) {
  return (
    <div role="status" className="flex items-start gap-2 rounded-2xl border border-warning/50 bg-warning-soft p-3 text-[12.5px] text-warning-strong">
      <Settings2 className="mt-0.5 size-4 shrink-0" aria-hidden />
      <div>
        <p className="font-medium">Setup required</p>
        <p>{message}</p>
      </div>
    </div>
  );
}

export function ClassificationJobs({ preselect }: { preselect?: string | null }) {
  const qc = useQueryClient();
  const jobs = useJobs();
  const docs = useDocuments();
  const [selected, setSelected] = useState<Set<string>>(() => new Set(preselect ? [preselect] : []));
  const [notice, setNotice] = useState<string | null>(null);

  const eligible = (docs.data?.items ?? []).filter((d) => !d.specimen.content_type.startsWith("image/"));
  const unsupported = (docs.data?.items ?? []).filter((d) => d.specimen.content_type.startsWith("image/"));

  const create = useMutation({
    mutationFn: (ids: string[]) =>
      apiRequest("/api/classification-jobs", ClassificationJob, { method: "POST", body: { specimen_ids: ids } }),
    onSuccess: async () => {
      setSelected(new Set());
      setNotice(null);
      await Promise.all([qc.invalidateQueries({ queryKey: ["jobs"] }), qc.invalidateQueries({ queryKey: ["documents"] })]);
    },
  });
  const refresh = useMutation({
    mutationFn: (id: string) => apiRequest(`/api/classification-jobs/${id}/refresh`, JobRefresh, { method: "POST" }),
    onSuccess: async (r) => {
      setNotice(
        r.job.status === "complete"
          ? `Job complete: ${r.findings_created} new finding(s), ${r.findings_duplicate} already recorded.`
          : `Macie reports the job is ${humanise(r.job.status)}. Results appear only after completion.`,
      );
      await qc.invalidateQueries();
    },
    onError: (e) => setNotice(e instanceof ApiError ? e.message : "Refresh failed."),
  });

  const createErr = create.error instanceof ApiError ? create.error : null;

  return (
    <section aria-labelledby="classification-jobs" className="lab-panel p-5">
      <div className="mb-3 flex items-center justify-between gap-2">
        <div>
          <h2 id="classification-jobs" className="text-[16px] font-semibold tracking-tight">
            Macie classification jobs
          </h2>
          <p className="text-[12.5px] text-slate-strong">On-demand, targeted to selected specimens. Macie runs asynchronously.</p>
        </div>
        <button
          type="button"
          onClick={() => void jobs.refetch()}
          aria-label="Reload job list"
          className="grid size-8 place-items-center rounded-full bg-white ring-1 ring-line hover:ring-line-strong"
        >
          <RefreshCw className={`size-4 ${jobs.isFetching ? "animate-spin" : ""}`} aria-hidden />
        </button>
      </div>

      <fieldset className="rounded-2xl bg-porcelain/70 p-3 ring-1 ring-line">
        <legend className="px-1 text-[12px] font-medium text-slate-strong">Select specimens to scan</legend>
        <div className="mt-1 flex flex-wrap gap-2">
          {eligible.map(({ specimen: s }) => (
            <label key={s.id} className="inline-flex cursor-pointer items-center gap-2 rounded-full bg-white px-3 py-1.5 text-[12.5px] ring-1 ring-line has-[:checked]:bg-surface-lavender has-[:checked]:ring-lavender">
              <input
                type="checkbox"
                className="accent-[#5d4bc4]"
                checked={selected.has(s.id)}
                onChange={(e) => {
                  const next = new Set(selected);
                  if (e.target.checked) next.add(s.id);
                  else next.delete(s.id);
                  setSelected(next);
                }}
              />
              {s.filename}
              <span className="text-[11px] text-slate-strong">· {humanise(s.classification_status)}</span>
            </label>
          ))}
        </div>
        {unsupported.length > 0 && (
          <p className="mt-2 text-[11.5px] text-warning-strong">
            Not scannable: {unsupported.map((u) => u.specimen.filename).join(", ")} — image formats are unsupported by Macie (no OCR).
          </p>
        )}
        <button
          type="button"
          disabled={selected.size === 0 || create.isPending}
          onClick={() => create.mutate([...selected])}
          className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-violet-strong px-3.5 py-2 text-[12.5px] font-medium text-white disabled:cursor-not-allowed disabled:opacity-50"
        >
          {create.isPending ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : <Play className="size-3.5" aria-hidden />}
          Run targeted scan
        </button>
      </fieldset>

      <div aria-live="polite" className="mt-3 space-y-2">
        {createErr?.code === "setup_required" && <SetupRequired message={createErr.message} />}
        {createErr && createErr.code !== "setup_required" && <ErrorState error={createErr} />}
        {notice && <p className="text-[12.5px] text-slate-strong">{notice}</p>}
      </div>

      <div className="mt-3">
        {jobs.isPending ? (
          <LoadingRows rows={2} label="Loading jobs" />
        ) : jobs.isError ? (
          <ErrorState error={jobs.error} onRetry={() => void jobs.refetch()} />
        ) : jobs.data.items.length === 0 ? (
          <EmptyState title="No classification jobs yet" />
        ) : (
          <ul className="divide-y divide-line">
            {jobs.data.items.map((j) => (
              <li key={j.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5">
                <span className="lab-mono text-[12px] font-medium text-ink">{j.id}</span>
                <JobStatusLabel status={j.status} />
                <span className="min-w-0 flex-1 truncate text-[12.5px] text-slate-strong" title={j.name}>
                  {j.name}
                </span>
                <span className="text-[11.5px] text-slate-strong">{formatDateTime(j.created_at)}</span>
                <ProvenanceBadge provenance={j.provenance} />
                {j.provenance === "live_aws" ? (
                  <button
                    type="button"
                    onClick={() => refresh.mutate(j.id)}
                    disabled={refresh.isPending}
                    className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1 text-[11.5px] font-medium ring-1 ring-line hover:ring-line-strong"
                  >
                    <RefreshCw className="size-3" aria-hidden /> Check status
                  </button>
                ) : null}
                {j.status_reason && <p className="w-full text-[11.5px] text-warning-strong">{j.status_reason}</p>}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
