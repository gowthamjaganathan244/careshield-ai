"use client";

import { ArrowUpRight, Waypoints } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useState } from "react";
import type { GraphNode } from "@/lib/api/schemas";
import { useOverviewGraph } from "@/lib/api/hooks";
import { ProvenanceBadge } from "@/components/ui/badges";
import { EmptyState, ErrorState, Skeleton } from "@/components/ui/QueryState";

// React Flow is heavy — load it lazily on the client only.
const EvidenceGraph = dynamic(() => import("@/components/graph/EvidenceGraph").then((m) => m.EvidenceGraph), {
  ssr: false,
  loading: () => <Skeleton className="h-[420px] w-full" />,
});

export function PrivacyRiskMap() {
  const graph = useOverviewGraph();
  const [selected, setSelected] = useState<GraphNode | null>(null);

  return (
    <section aria-labelledby="risk-map" className="lab-panel p-5">
      <div className="mb-3 flex items-start justify-between gap-3">
        <div>
          <h2 id="risk-map" className="flex items-center gap-2 text-[16px] font-semibold tracking-tight">
            <Waypoints className="size-4 text-violet-strong" aria-hidden /> Privacy Risk Map
          </h2>
          <p className="text-[12.5px] text-slate-strong">Relationships between stored resources, findings, access decisions and cases.</p>
        </div>
      </div>
      {graph.isPending ? (
        <Skeleton className="h-[420px] w-full" />
      ) : graph.isError ? (
        <ErrorState error={graph.error} onRetry={() => void graph.refetch()} />
      ) : graph.data.nodes.length === 0 ? (
        <EmptyState title="No relationships recorded yet" />
      ) : (
        <div className="grid gap-3 lg:grid-cols-[1fr_280px]">
          <EvidenceGraph graph={graph.data} selectedId={selected?.id ?? null} onSelect={setSelected} label="Privacy risk relationship graph" className="h-[420px]" />
          <aside aria-live="polite" className="flex flex-col gap-3 rounded-2xl bg-porcelain/70 p-4 ring-1 ring-line">
            <label className="flex flex-col gap-1 text-[11.5px] font-medium text-slate-strong">
              Inspect entity
              <select
                value={selected?.id ?? ""}
                onChange={(e) => setSelected(graph.data.nodes.find((n) => n.id === e.target.value) ?? null)}
                className="h-9 rounded-xl border border-line bg-white px-2 text-[12.5px] text-ink"
              >
                <option value="">Select a node…</option>
                {graph.data.nodes.map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.label}
                  </option>
                ))}
              </select>
            </label>
            {selected ? (
              <div className="space-y-2">
                <p className="text-[13.5px] font-semibold break-words">{selected.label}</p>
                <p className="text-[12px] text-slate-strong break-words">{selected.detail}</p>
                <ProvenanceBadge provenance={selected.provenance} />
                <ul className="space-y-1 pt-1 text-[11.5px] text-slate-strong">
                  {graph.data.edges
                    .filter((e) => e.source === selected.id || e.target === selected.id)
                    .map((e) => (
                      <li key={e.id}>
                        <span className="font-medium text-ink">{e.meaning}</span> · {e.basis}
                      </li>
                    ))}
                </ul>
                {selected.href && (
                  <Link href={selected.href} className="inline-flex items-center gap-1 text-[12.5px] font-medium text-violet-strong hover:underline">
                    Open investigation <ArrowUpRight className="size-3.5" aria-hidden />
                  </Link>
                )}
              </div>
            ) : (
              <p className="text-[12px] text-slate-strong">Select a node to see its recorded relationships.</p>
            )}
            <p className="mt-auto text-[11px] text-slate">{graph.data.notes[0]}</p>
          </aside>
        </div>
      )}
    </section>
  );
}
