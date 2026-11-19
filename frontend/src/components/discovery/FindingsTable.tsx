"use client";

import { Filter } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { useDocuments, useFindings } from "@/lib/api/hooks";
import { Severity } from "@/lib/api/schemas";
import { formatDateTime } from "@/lib/format";
import { Pill, ProvenanceBadge, SeverityBadge } from "@/components/ui/badges";
import { EmptyState, ErrorState, LoadingRows } from "@/components/ui/QueryState";

export function FindingsTable({ initialSpecimen }: { initialSpecimen?: string | null }) {
  const [severity, setSeverity] = useState("");
  const [specimen, setSpecimen] = useState(initialSpecimen ?? "");
  const [detection, setDetection] = useState("");
  const findings = useFindings({ provider: "macie", severity, specimen_id: specimen, detection_type: detection });
  const all = useFindings({ provider: "macie" });
  const docs = useDocuments();
  const names = useMemo(() => new Map((docs.data?.items ?? []).map((d) => [d.specimen.id, d.specimen.filename])), [docs.data]);
  const detectionTypes = useMemo(
    () => [...new Set((all.data?.items ?? []).flatMap((f) => f.detections.map((d) => d.type)))].sort(),
    [all.data],
  );

  const select = "h-9 rounded-xl border border-line bg-white px-2 text-[12.5px] text-ink";
  return (
    <section aria-labelledby="macie-findings" className="lab-panel p-5">
      <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="macie-findings" className="text-[16px] font-semibold tracking-tight">
            Sensitive-data findings
          </h2>
          <p className="text-[12.5px] text-slate-strong">Provider severity is shown as reported by Macie; local triage priority is separate.</p>
        </div>
        <div className="flex flex-wrap items-end gap-2" role="group" aria-label="Filter findings">
          <Filter className="mb-2.5 size-4 text-slate" aria-hidden />
          <label className="flex flex-col text-[11px] font-medium text-slate-strong">
            Severity
            <select className={select} value={severity} onChange={(e) => setSeverity(e.target.value)}>
              <option value="">All</option>
              {Severity.options.map((s) => (
                <option key={s} value={s}>
                  {s[0]!.toUpperCase() + s.slice(1)}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col text-[11px] font-medium text-slate-strong">
            Specimen
            <select className={select} value={specimen} onChange={(e) => setSpecimen(e.target.value)}>
              <option value="">All</option>
              {[...names].map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col text-[11px] font-medium text-slate-strong">
            Detection type
            <select className={select} value={detection} onChange={(e) => setDetection(e.target.value)}>
              <option value="">All</option>
              {detectionTypes.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>

      {findings.isPending ? (
        <LoadingRows rows={3} label="Loading findings" />
      ) : findings.isError ? (
        <ErrorState error={findings.error} onRetry={() => void findings.refetch()} />
      ) : findings.data.items.length === 0 ? (
        <EmptyState title="No findings match these filters" />
      ) : (
        <div className="-mx-2 overflow-x-auto">
          <table className="w-full min-w-[980px] border-separate border-spacing-0 text-left text-[12.5px]">
            <thead>
              <tr className="text-[11px] uppercase tracking-wide text-slate-strong">
                {["Finding", "S3 object", "Detections", "Provider severity", "Triage", "First / last observed", "Job", "Case"].map((h) => (
                  <th key={h} scope="col" className="px-2 pb-2 font-semibold">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {findings.data.items.map((f) => (
                <tr key={f.id} className="align-top">
                  <td className="border-t border-line px-2 py-2.5">
                    <p className="font-medium">{f.type}</p>
                    <p className="lab-mono text-[11px] text-slate-strong" title="AWS finding ID">
                      {f.provider_finding_id}
                    </p>
                    <ProvenanceBadge provenance={f.provenance} className="mt-1" />
                  </td>
                  <td className="border-t border-line px-2 py-2.5">
                    <p>{f.specimen_id ? (names.get(f.specimen_id) ?? f.specimen_id) : "—"}</p>
                    <p className="lab-mono max-w-[220px] truncate text-[11px] text-slate-strong" title={f.resource.identifier}>
                      {f.resource.identifier}
                    </p>
                  </td>
                  <td className="border-t border-line px-2 py-2.5">
                    <ul className="space-y-0.5">
                      {f.detections.map((d) => (
                        <li key={d.type}>
                          <span className="lab-mono text-[11.5px]">{d.type}</span> <span className="text-slate-strong">×{d.count}</span>
                        </li>
                      ))}
                    </ul>
                  </td>
                  <td className="border-t border-line px-2 py-2.5">
                    <SeverityBadge severity={f.provider_severity} />
                  </td>
                  <td className="border-t border-line px-2 py-2.5">
                    <Pill className="lab-mono uppercase">{f.triage_priority}</Pill>
                  </td>
                  <td className="border-t border-line px-2 py-2.5 text-slate-strong">
                    <p>{formatDateTime(f.first_observed_at)}</p>
                    <p>{formatDateTime(f.last_observed_at)}</p>
                  </td>
                  <td className="lab-mono border-t border-line px-2 py-2.5 text-[11.5px]">{f.job_id ?? "—"}</td>
                  <td className="border-t border-line px-2 py-2.5">
                    {f.investigation_id ? (
                      <Link href={`/investigations/${f.investigation_id}`} className="lab-mono text-violet-strong hover:underline">
                        {f.investigation_id}
                      </Link>
                    ) : (
                      <span className="text-slate-strong">Not linked</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
