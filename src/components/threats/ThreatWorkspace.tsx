"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, CircleDashed, CircleX, Loader2, Radar, Search, ShieldAlert, TestTube2 } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useState } from "react";
import { apiRequest, ApiError } from "@/lib/api/client";
import { useAttackPath, useMe, usePosture, useThreatDetail, useThreats } from "@/lib/api/hooks";
import { SampleResult, SecurityFinding, Severity, type GraphNode, type PostureCheck } from "@/lib/api/schemas";
import { cn } from "@/lib/cn";
import { formatDateTime, humanise } from "@/lib/format";
import { SetupRequired } from "@/components/discovery/ClassificationJobs";
import { ProvenanceBadge, SeverityBadge } from "@/components/ui/badges";
import { EmptyState, ErrorState, LoadingRows, Skeleton } from "@/components/ui/QueryState";

const EvidenceGraph = dynamic(() => import("@/components/graph/EvidenceGraph").then((m) => m.EvidenceGraph), {
  ssr: false,
  loading: () => <Skeleton className="h-[360px] w-full" />,
});

const PROVIDER: Record<string, string> = { guardduty: "GuardDuty", security_hub: "Security Hub", macie: "Macie" };
const select = "h-9 rounded-xl border border-line bg-white px-2 text-[12.5px] text-ink";

function Queue({ selected, onSelect }: { selected: string | null; onSelect: (id: string) => void }) {
  const [q, setQ] = useState("");
  const [provider, setProvider] = useState("");
  const [severity, setSeverity] = useState("");
  const [status, setStatus] = useState("");
  const [sort, setSort] = useState("newest");
  const threats = useThreats({ q, provider, severity, status, sort });
  return (
    <section aria-labelledby="threat-queue" className="lab-panel p-5">
      <h2 id="threat-queue" className="text-[16px] font-semibold tracking-tight">
        Investigation queue
      </h2>
      <div className="mt-3 flex flex-wrap items-end gap-2" role="group" aria-label="Filter threat findings">
        <label className="relative flex-1">
          <span className="sr-only">Search findings</span>
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-slate" aria-hidden />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search ID, type, resource…" className={`${select} w-full min-w-[180px] pl-8`} />
        </label>
        <label className="flex flex-col text-[11px] font-medium text-slate-strong">
          Provider
          <select className={select} value={provider} onChange={(e) => setProvider(e.target.value)}>
            <option value="">All</option>
            <option value="guardduty">GuardDuty</option>
            <option value="security_hub">Security Hub</option>
          </select>
        </label>
        <label className="flex flex-col text-[11px] font-medium text-slate-strong">
          Severity
          <select className={select} value={severity} onChange={(e) => setSeverity(e.target.value)}>
            <option value="">All</option>
            {Severity.options.map((s) => (
              <option key={s} value={s}>
                {humanise(s)}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col text-[11px] font-medium text-slate-strong">
          Status
          <select className={select} value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">All</option>
            {["new", "notified", "suppressed", "resolved"].map((s) => (
              <option key={s} value={s}>
                {humanise(s)}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col text-[11px] font-medium text-slate-strong">
          Sort
          <select className={select} value={sort} onChange={(e) => setSort(e.target.value)}>
            <option value="newest">Newest</option>
            <option value="severity">Severity</option>
          </select>
        </label>
      </div>
      <div className="mt-3">
        {threats.isPending ? (
          <LoadingRows rows={3} />
        ) : threats.isError ? (
          <ErrorState error={threats.error} onRetry={() => void threats.refetch()} />
        ) : threats.data.items.length === 0 ? (
          <EmptyState title="No threat findings match">
            GuardDuty and Security Hub findings appear here after EventBridge ingestion.
          </EmptyState>
        ) : (
          <ul className="divide-y divide-line" role="listbox" aria-label="Threat findings">
            {threats.data.items.map((f) => (
              <li key={f.id} role="option" aria-selected={selected === f.id}>
                <button
                  type="button"
                  onClick={() => onSelect(f.id)}
                  className={cn(
                    "flex w-full flex-wrap items-center gap-x-3 gap-y-1 rounded-xl px-2 py-2.5 text-left transition-colors",
                    selected === f.id ? "bg-surface-lavender" : "hover:bg-surface-blue/50",
                  )}
                >
                  <SeverityBadge severity={f.provider_severity} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[12.5px] font-medium">{f.title}</span>
                    <span className="lab-mono block truncate text-[11px] text-slate-strong">
                      {PROVIDER[f.provider]} · {f.type} · {f.resource.identifier}
                    </span>
                  </span>
                  <span className="text-[11px] text-slate-strong">{humanise(f.workflow_status)}</span>
                  <span className="text-[11px] text-slate-strong">{formatDateTime(f.last_observed_at)}</span>
                  <ProvenanceBadge provenance={f.provenance} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

function Detail({ id }: { id: string }) {
  const qc = useQueryClient();
  const detail = useThreatDetail(id);
  const graph = useAttackPath(id);
  const [node, setNode] = useState<GraphNode | null>(null);
  const triage = useMutation({
    mutationFn: (workflow_status: string) =>
      apiRequest(`/api/threats/findings/${id}/triage`, SecurityFinding, { method: "PATCH", body: { workflow_status } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["threats"] }),
  });
  if (detail.isPending) return <Skeleton className="h-96" />;
  if (detail.isError) return <ErrorState error={detail.error} />;
  const f = detail.data.finding;
  return (
    <div className="flex flex-col gap-5">
      <section aria-labelledby="finding-details" className="lab-panel p-5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <h2 id="finding-details" className="text-[16px] font-semibold tracking-tight">
            Finding details
          </h2>
          <ProvenanceBadge provenance={f.provenance} />
        </div>
        <p className="mt-1 text-[13px] font-medium">{f.title}</p>
        <p className="text-[12.5px] text-slate-strong">{f.description}</p>
        <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-[12.5px]">
          <dt className="text-slate-strong">Source</dt>
          <dd>{PROVIDER[f.provider]}</dd>
          <dt className="text-slate-strong">Original ID</dt>
          <dd className="lab-mono break-all text-[11.5px]">{f.provider_finding_id}</dd>
          <dt className="text-slate-strong">Region</dt>
          <dd className="lab-mono">{f.resource.region}</dd>
          <dt className="text-slate-strong">Resource</dt>
          <dd className="lab-mono break-all text-[11.5px]">
            {f.resource.type} · {f.resource.identifier}
          </dd>
          <dt className="text-slate-strong">Provider severity</dt>
          <dd>
            <SeverityBadge severity={f.provider_severity} />
          </dd>
          <dt className="text-slate-strong">Observed</dt>
          <dd>
            {formatDateTime(f.first_observed_at)} → {formatDateTime(f.last_observed_at)}
          </dd>
          <dt className="text-slate-strong">Case</dt>
          <dd>
            {f.investigation_id ? (
              <Link className="lab-mono text-violet-strong hover:underline" href={`/investigations/${f.investigation_id}`}>
                {f.investigation_id}
              </Link>
            ) : (
              "Not linked"
            )}
          </dd>
        </dl>
        <label className="mt-3 flex items-center gap-2 text-[12px] font-medium text-slate-strong">
          Triage state
          <select className={select} value={f.workflow_status} disabled={triage.isPending} onChange={(e) => triage.mutate(e.target.value)}>
            {["new", "notified", "suppressed", "resolved"].map((s) => (
              <option key={s} value={s}>
                {humanise(s)}
              </option>
            ))}
          </select>
        </label>
        {f.recommended_steps.length > 0 && (
          <>
            <h3 className="mt-4 text-[13px] font-semibold">Recommended investigation steps</h3>
            <ol className="mt-1 list-decimal space-y-0.5 pl-5 text-[12.5px] text-slate-strong">
              {f.recommended_steps.map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ol>
          </>
        )}
        {detail.data.related_events.length > 0 && (
          <>
            <h3 className="mt-4 text-[13px] font-semibold">Relevant evidence</h3>
            <ul className="mt-1 space-y-1 text-[12px]">
              {detail.data.related_events.map((e) => (
                <li key={e.id} className="flex flex-wrap gap-x-2">
                  <span>{e.summary}</span>
                  <span className="text-slate-strong">{formatDateTime(e.occurred_at)}</span>
                  <span className="lab-mono text-slate">{e.id}</span>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      <section aria-labelledby="attack-path" className="lab-panel p-5">
        <h2 id="attack-path" className="text-[16px] font-semibold tracking-tight">
          Attack Path Explorer
        </h2>
        <p className="text-[12.5px] text-slate-strong">Solid edges are recorded evidence. Dashed edges are unverified hypotheses — not proof of compromise.</p>
        <div className="mt-3">
          {graph.data ? (
            <>
              <EvidenceGraph graph={graph.data} selectedId={node?.id ?? null} onSelect={setNode} label="Attack path evidence graph" className="h-[360px]" />
              {node && (
                <p aria-live="polite" className="mt-2 text-[12.5px]">
                  <span className="font-medium">{node.label}</span> — {node.detail}
                </p>
              )}
              <ul className="mt-2 space-y-0.5 text-[11.5px] text-slate-strong">
                {graph.data.notes.map((n) => (
                  <li key={n}>{n}</li>
                ))}
              </ul>
            </>
          ) : graph.isError ? (
            <ErrorState error={graph.error} />
          ) : (
            <Skeleton className="h-[360px]" />
          )}
        </div>
      </section>
    </div>
  );
}

const CHECK = {
  passed: { Icon: CheckCircle2, cls: "text-success-strong", label: "Passed" },
  failed: { Icon: CircleX, cls: "text-critical-strong", label: "Failed" },
  not_evaluated: { Icon: CircleDashed, cls: "text-slate-strong", label: "Not evaluated" },
  error: { Icon: ShieldAlert, cls: "text-warning-strong", label: "Error" },
} satisfies Record<PostureCheck["status"], unknown>;

function PosturePanel() {
  const p = usePosture();
  return (
    <section aria-labelledby="posture" className="lab-panel p-5">
      <h2 id="posture" className="text-[16px] font-semibold tracking-tight">
        Verified security checks
      </h2>
      {p.isPending ? (
        <LoadingRows rows={4} />
      ) : p.isError ? (
        <ErrorState error={p.error} />
      ) : (
        <>
          <ul className="mt-2 divide-y divide-line">
            {p.data.checks.map((c) => {
              const m = CHECK[c.status];
              return (
                <li key={c.key} className="flex items-start gap-2.5 py-2">
                  <m.Icon className={cn("mt-0.5 size-4", m.cls)} aria-hidden />
                  <div className="min-w-0 flex-1">
                    <p className="text-[12.5px] font-medium">{c.label}</p>
                    <p className="text-[11.5px] text-slate-strong">{c.detail}</p>
                  </div>
                  <span className={cn("text-[11.5px] font-medium", m.cls)}>{m.label}</span>
                </li>
              );
            })}
          </ul>
          <p className="mt-2 text-[11.5px] text-slate">{p.data.note}</p>
        </>
      )}
    </section>
  );
}

function SamplesPanel() {
  const me = useMe();
  const qc = useQueryClient();
  const gen = useMutation({
    mutationFn: () => apiRequest("/api/threats/samples", SampleResult, { method: "POST" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["threats"] }),
  });
  const isAdmin = me.data?.roles.includes("security_admin");
  const err = gen.error instanceof ApiError ? gen.error : null;
  return (
    <section aria-labelledby="samples" className="lab-panel p-5">
      <h2 id="samples" className="flex items-center gap-2 text-[16px] font-semibold tracking-tight">
        <TestTube2 className="size-4 text-warning-strong" aria-hidden /> AWS sample findings
      </h2>
      <p className="mt-1 text-[12.5px] text-slate-strong">
        GuardDuty can generate sample findings for demonstrations. They are labelled <strong>AWS sample</strong> on ingestion. CareShield never
        launches real attacks to manufacture findings.
      </p>
      <button
        type="button"
        disabled={!isAdmin || gen.isPending}
        onClick={() => gen.mutate()}
        className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-white px-3.5 py-1.5 text-[12.5px] font-medium ring-1 ring-line hover:ring-line-strong disabled:opacity-50"
      >
        {gen.isPending ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : <Radar className="size-3.5" aria-hidden />}
        Generate GuardDuty samples
      </button>
      {!isAdmin && <p className="mt-1 text-[11.5px] text-slate-strong">Security administrators only.</p>}
      <div aria-live="polite" className="mt-2">
        {err?.code === "setup_required" && <SetupRequired message={err.message} />}
        {err && err.code !== "setup_required" && <ErrorState error={err} />}
        {gen.data && <p className="text-[12.5px] text-success-strong">{gen.data.note}</p>}
      </div>
    </section>
  );
}

export function ThreatWorkspace() {
  const [selected, setSelected] = useState<string | null>("fnd-gd-0145");
  return (
    <div className="flex flex-col gap-5">
      <div className="grid gap-5 xl:grid-cols-[1fr_1.1fr]">
        <div className="flex flex-col gap-5">
          <Queue selected={selected} onSelect={setSelected} />
          <PosturePanel />
          <SamplesPanel />
        </div>
        {selected ? <Detail id={selected} /> : <EmptyState title="Select a finding to inspect it" />}
      </div>
    </div>
  );
}
