"use client";

import { CheckCircle2, CircleDashed, CircleX, FileLock2, KeyRound, ShieldAlert, ShieldCheck, UserRound } from "lucide-react";
import dynamic from "next/dynamic";
import { useState } from "react";
import { useCaseAccess, useCaseConsent, useCaseEncryption, useCaseGraph } from "@/lib/api/hooks";
import type { AuthorisationDecision, GraphNode, PostureCheck, ReferralAccessGrant, SecurityEvent } from "@/lib/api/schemas";
import { cn } from "@/lib/cn";
import { formatDateTime } from "@/lib/format";
import { EVENT_SOURCE } from "@/components/laboratory/RecentEvents";
import { Pill, ProvenanceBadge } from "@/components/ui/badges";
import { ErrorState, Skeleton } from "@/components/ui/QueryState";

const EvidenceGraph = dynamic(() => import("@/components/graph/EvidenceGraph").then((m) => m.EvidenceGraph), {
  ssr: false,
  loading: () => <Skeleton className="h-[420px] w-full" />,
});

export function DecisionRow({ d }: { d: AuthorisationDecision }) {
  const allow = d.decision === "allow";
  return (
    <li className="flex items-start gap-2.5 rounded-xl bg-white p-3 ring-1 ring-line">
      {allow ? <CheckCircle2 className="mt-0.5 size-4 text-success-strong" aria-hidden /> : <CircleX className="mt-0.5 size-4 text-critical-strong" aria-hidden />}
      <div className="min-w-0 flex-1 text-[12.5px]">
        <p className="font-medium">
          <span className="lab-mono">{d.principal_id}</span> · {d.action} → <span className={allow ? "text-success-strong" : "text-critical-strong"}>{allow ? "ALLOWED" : "DENIED"}</span>
        </p>
        <p className="lab-mono mt-0.5 break-words text-[11px] text-slate-strong">{d.reasons.join(" · ")}</p>
        <p className="mt-0.5 text-[11px] text-slate-strong">
          {formatDateTime(d.evaluated_at)} · engine: {d.engine.replace("_", " ")} · {d.correlation_id}
        </p>
      </div>
      <ProvenanceBadge provenance={d.provenance} />
    </li>
  );
}

export function GrantCard({ g }: { g: ReferralAccessGrant }) {
  const active = g.status === "active";
  return (
    <div className="rounded-xl bg-white p-3 ring-1 ring-line">
      <div className="flex flex-wrap items-center gap-2">
        <FileLock2 className="size-4 text-violet-strong" aria-hidden />
        <span className="lab-mono text-[12px] font-medium">{g.id}</span>
        <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium", active ? "bg-success-soft text-success-strong" : "bg-critical-soft text-critical-strong")}>
          {active ? <CheckCircle2 className="size-3" aria-hidden /> : <CircleX className="size-3" aria-hidden />}
          {g.status}
        </span>
        <ProvenanceBadge provenance={g.provenance} />
      </div>
      <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-[12px]">
        <dt className="text-slate-strong">Grantee</dt>
        <dd className="lab-mono">{g.grantee_id}</dd>
        <dt className="text-slate-strong">Purpose</dt>
        <dd>{g.purpose}</dd>
        <dt className="text-slate-strong">Permissions</dt>
        <dd>{g.permissions.join(", ")}</dd>
        <dt className="text-slate-strong">Valid</dt>
        <dd>
          {formatDateTime(g.valid_from)} → {formatDateTime(g.valid_until)}
        </dd>
        {g.withdrawn_at && (
          <>
            <dt className="text-slate-strong">Withdrawn</dt>
            <dd>
              {formatDateTime(g.withdrawn_at)} by <span className="lab-mono">{g.withdrawn_by}</span>
            </dd>
          </>
        )}
      </dl>
    </div>
  );
}

export function AccessLens({ caseId }: { caseId: string }) {
  const graph = useCaseGraph(caseId);
  const access = useCaseAccess(caseId);
  const [selected, setSelected] = useState<GraphNode | null>(null);
  return (
    <div className="flex flex-col gap-4">
      <div>
        <h3 className="text-[14px] font-semibold">Exposure Trace</h3>
        <p className="text-[12px] text-slate-strong">User → grant / authorisation decision → S3 object, from recorded data only. Dashed edges would be unverified hypotheses.</p>
      </div>
      {graph.isPending ? (
        <Skeleton className="h-[420px]" />
      ) : graph.isError ? (
        <ErrorState error={graph.error} />
      ) : (
        <EvidenceGraph graph={graph.data} selectedId={selected?.id ?? null} onSelect={setSelected} label="Exposure trace graph" className="h-[420px]" />
      )}
      {selected && (
        <div aria-live="polite" className="rounded-xl bg-porcelain/80 p-3 text-[12.5px] ring-1 ring-line">
          <p className="font-semibold">{selected.label}</p>
          <p className="text-slate-strong">{selected.detail}</p>
          <ul className="mt-1 text-[11.5px] text-slate-strong">
            {graph.data?.edges
              .filter((e) => e.source === selected.id || e.target === selected.id)
              .map((e) => (
                <li key={e.id}>
                  {e.meaning} · <span className="font-medium">{e.basis}</span>
                </li>
              ))}
          </ul>
        </div>
      )}
      {access.data && (
        <div className="grid gap-3 md:grid-cols-2">
          <div className="rounded-xl bg-white p-3 ring-1 ring-line text-[12.5px]">
            <p className="font-semibold">IAM / storage verification</p>
            <p className="mt-1 flex items-center gap-1.5">
              {access.data.iam.status === "verified" ? <ShieldCheck className="size-4 text-success-strong" aria-hidden /> : <CircleDashed className="size-4 text-slate" aria-hidden />}
              {access.data.iam.status === "verified" ? "Verified" : "Not evaluated"}
            </p>
            <p className="text-[11.5px] text-slate-strong">{access.data.iam.detail}</p>
          </div>
          <div className="rounded-xl bg-white p-3 ring-1 ring-line text-[12.5px]">
            <p className="font-semibold">Public access</p>
            <p className="mt-1">{access.data.public_access === "not_public_verified" ? "Not public (verified)" : "Not evaluated"}</p>
            <p className="text-[11.5px] text-slate-strong">{access.data.note}</p>
          </div>
        </div>
      )}
    </div>
  );
}

function CheckRow({ c }: { c: PostureCheck }) {
  const map = {
    passed: { Icon: CheckCircle2, cls: "text-success-strong", label: "Passed" },
    failed: { Icon: CircleX, cls: "text-critical-strong", label: "Failed" },
    not_evaluated: { Icon: CircleDashed, cls: "text-slate-strong", label: "Not evaluated" },
    error: { Icon: ShieldAlert, cls: "text-warning-strong", label: "Error" },
  }[c.status];
  return (
    <li className="flex items-start gap-2.5 py-2">
      <map.Icon className={cn("mt-0.5 size-4", map.cls)} aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="text-[12.5px] font-medium">{c.label}</p>
        <p className="text-[11.5px] text-slate-strong">{c.detail}</p>
      </div>
      <span className={cn("text-[11.5px] font-medium", map.cls)}>{map.label}</span>
    </li>
  );
}

export function EncryptionLens({ caseId }: { caseId: string }) {
  const enc = useCaseEncryption(caseId);
  if (enc.isPending) return <Skeleton className="h-60" />;
  if (enc.isError) return <ErrorState error={enc.error} />;
  const o = enc.data.object_encryption;
  return (
    <div className="flex flex-col gap-4">
      <div className="rounded-2xl bg-gradient-to-br from-surface-blue to-surface-lavender p-4 ring-1 ring-line">
        <div className="flex items-center gap-2">
          <KeyRound className="size-5 text-violet-strong" aria-hidden />
          <h3 className="text-[14px] font-semibold">Object encryption</h3>
          {o && <ProvenanceBadge provenance={o.provenance} />}
        </div>
        {o ? (
          <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-[12.5px]">
            <dt className="text-slate-strong">Algorithm</dt>
            <dd className="lab-mono">{o.algorithm}</dd>
            <dt className="text-slate-strong">Key reference</dt>
            <dd className="lab-mono break-all">{o.kms_key_ref ?? "—"}</dd>
            <dt className="text-slate-strong">S3 Bucket Key</dt>
            <dd>{o.bucket_key_enabled == null ? "Unknown" : o.bucket_key_enabled ? "Enabled" : "Disabled"}</dd>
            <dt className="text-slate-strong">Verification</dt>
            <dd>{o.verified ? "Read from live object metadata" : "Configured value — not verified against a live object"}</dd>
          </dl>
        ) : (
          <p className="mt-2 text-[12.5px] text-slate-strong">No specimen is attached to this investigation.</p>
        )}
      </div>
      <div className="rounded-2xl bg-white p-4 ring-1 ring-line">
        <h3 className="text-[14px] font-semibold">Bucket controls</h3>
        <ul className="divide-y divide-line">
          {enc.data.bucket_checks.map((c) => (
            <CheckRow key={c.key} c={c} />
          ))}
        </ul>
        <p className="mt-2 text-[11.5px] text-slate">{enc.data.note}</p>
      </div>
    </div>
  );
}

export function ConsentLens({ caseId }: { caseId: string }) {
  const c = useCaseConsent(caseId);
  if (c.isPending) return <Skeleton className="h-60" />;
  if (c.isError) return <ErrorState error={c.error} />;
  const items = [
    ...c.data.consents.map((x) => ({ at: x.recorded_at, kind: "consent" as const, x })),
    ...c.data.grants.map((x) => ({ at: x.valid_from, kind: "grant" as const, x })),
    ...c.data.grants.filter((g) => g.withdrawn_at).map((x) => ({ at: x.withdrawn_at!, kind: "withdrawal" as const, x })),
    ...c.data.decisions.map((x) => ({ at: x.evaluated_at, kind: "decision" as const, x })),
  ].sort((a, b) => a.at.localeCompare(b.at));
  return (
    <div className="flex flex-col gap-4">
      <p className="rounded-xl bg-surface-lavender/70 p-3 text-[12px] text-slate-strong ring-1 ring-lavender/40">{c.data.note}</p>
      {c.data.grants.map((g) => (
        <GrantCard key={g.id} g={g} />
      ))}
      <div>
        <h3 className="mb-2 text-[14px] font-semibold">Consent &amp; referral timeline</h3>
        {items.length === 0 ? (
          <p className="text-[12.5px] text-slate-strong">No consent or referral records for this investigation.</p>
        ) : (
          <ol className="relative space-y-2.5 before:absolute before:left-[11px] before:top-1 before:bottom-1 before:w-px before:bg-line">
            {items.map((i) => (
              <li key={`${i.kind}-${i.x.id}-${i.at}`} className="relative flex gap-3">
                <span className="z-10 grid size-6 shrink-0 place-items-center rounded-full bg-white ring-1 ring-line">
                  {i.kind === "decision" ? (
                    i.x.decision === "allow" ? <CheckCircle2 className="size-3.5 text-success-strong" aria-hidden /> : <CircleX className="size-3.5 text-critical-strong" aria-hidden />
                  ) : i.kind === "withdrawal" ? (
                    <CircleX className="size-3.5 text-critical-strong" aria-hidden />
                  ) : i.kind === "grant" ? (
                    <FileLock2 className="size-3.5 text-violet-strong" aria-hidden />
                  ) : (
                    <UserRound className="size-3.5 text-clinical-strong" aria-hidden />
                  )}
                </span>
                <div className="text-[12.5px]">
                  <p className="font-medium">
                    {i.kind === "consent" && `Consent recorded for ${i.x.subject_ref}: ${i.x.scope}`}
                    {i.kind === "grant" && `Access granted to ${i.x.grantee_id} (${i.x.permissions.join(", ")})`}
                    {i.kind === "withdrawal" && `Access withdrawn from ${i.x.grantee_id}`}
                    {i.kind === "decision" && `${i.x.principal_id} ${i.x.action}: ${i.x.decision.toUpperCase()}`}
                  </p>
                  <p className="text-[11px] text-slate-strong">{formatDateTime(i.at)}</p>
                </div>
              </li>
            ))}
          </ol>
        )}
      </div>
    </div>
  );
}

export function EventsLens({ events, index, onSelect }: { events: SecurityEvent[]; index: number; onSelect: (i: number) => void }) {
  return (
    <ol className="space-y-1.5">
      {events.map((e, i) => {
        const s = EVENT_SOURCE[e.source] ?? EVENT_SOURCE.application!;
        return (
          <li key={e.id}>
            <button
              type="button"
              onClick={() => onSelect(i)}
              aria-current={i === index ? "step" : undefined}
              className={cn(
                "flex w-full items-start gap-3 rounded-xl p-2.5 text-left ring-1 transition-colors duration-150",
                i === index ? "bg-surface-lavender ring-lavender" : "bg-white ring-line hover:bg-surface-blue/50",
              )}
            >
              <s.Icon className="mt-0.5 size-4 shrink-0 text-violet-strong" aria-hidden />
              <span className="min-w-0 flex-1">
                <span className="block text-[12.5px] font-medium">{e.summary}</span>
                <span className="block text-[11px] text-slate-strong">
                  {s.label} · {formatDateTime(e.occurred_at)} · <span className="lab-mono">{e.type}</span>
                </span>
              </span>
              <Pill className="lab-mono">{i + 1}</Pill>
            </button>
          </li>
        );
      })}
    </ol>
  );
}
