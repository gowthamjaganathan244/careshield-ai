"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, ChevronDown, CircleX, FileJson, FileLock2, Loader2, ShieldCheck, Stethoscope, UserRound } from "lucide-react";
import { useState } from "react";
import { z } from "zod";
import { apiRequest, ApiError } from "@/lib/api/client";
import { useEnvironment, useMe, useReferral, useReferrals } from "@/lib/api/hooks";
import { cn } from "@/lib/cn";
import { formatDateTime } from "@/lib/format";
import { ProvenanceBadge } from "@/components/ui/badges";
import { ErrorState, LoadingRows } from "@/components/ui/QueryState";

type Outcome = { step: string; ok: boolean; message: string };

const STEP_ICON = { gp: Stethoscope, specialist: UserRound } as const;

export function ReferralWorkflow() {
  const qc = useQueryClient();
  const env = useEnvironment();
  const me = useMe();
  const referrals = useReferrals();
  const [refId, setRefId] = useState("ref-142");
  const detail = useReferral(refId);
  const [outcomes, setOutcomes] = useState<Outcome[]>([]);
  const demo = env.data?.auth_mode === "demo";
  const activeGrant = detail.data?.grants.find((g) => g.status === "active");
  const specialist = detail.data?.referral.performer_id ?? "u-specialist";
  const gp = detail.data?.referral.requester_id ?? "u-gp";

  const act = useMutation({
    mutationFn: async (step: "grant" | "access" | "withdraw" | "create") => {
      const as = (u: string) => (demo ? u : undefined);
      if (step === "create")
        return apiRequest("/api/referrals", z.looseObject({ referral: z.looseObject({ id: z.string() }) }), { method: "POST", body: { specialist_id: "u-specialist", reason: "Specialist review requested (synthetic scenario)" }, asUser: as("u-gp") });
      if (step === "grant")
        return apiRequest(`/api/referrals/${refId}/grants`, z.unknown(), { method: "POST", body: { grantee_id: specialist, purpose: "Specialist review of synthetic referral", valid_days: 14 }, asUser: as(gp) });
      if (step === "withdraw")
        return apiRequest(`/api/referrals/${refId}/grants/${activeGrant!.id}/withdraw`, z.unknown(), { method: "POST", body: { reason: "Synthetic episode of care complete" }, asUser: as(gp) });
      return apiRequest(`/api/referrals/${refId}/access`, z.unknown(), { method: "POST", asUser: as(specialist) });
    },
    onSuccess: async (data, step) => {
      const msg: Record<string, string> = { create: "Synthetic referral created", grant: "Access granted to the specialist", withdraw: "Access withdrawn", access: "Specialist request ALLOWED by current grant" };
      setOutcomes((o) => [{ step, ok: true, message: msg[step]! }, ...o].slice(0, 6));
      if (step === "create") setRefId(String((data as { referral: { id: string } }).referral.id));
      await qc.invalidateQueries();
    },
    onError: async (e, step) => {
      const err = e instanceof ApiError ? e : null;
      setOutcomes((o) => [{ step, ok: false, message: step === "access" && err?.code === "access_denied" ? "Specialist request DENIED — no active grant (evaluated against current state)" : (err?.message ?? "Request failed") }, ...o].slice(0, 6));
      await qc.invalidateQueries();
    },
  });

  const btn = "inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[12px] font-medium disabled:opacity-50";
  const step = (n: number, who: "gp" | "specialist", label: string, action: "grant" | "access" | "withdraw", disabled: boolean) => {
    const Icon = STEP_ICON[who];
    return (
      <li className="flex flex-wrap items-center gap-2 rounded-2xl bg-white p-3 ring-1 ring-line">
        <span className="grid size-6 place-items-center rounded-full bg-surface-lavender text-[11px] font-semibold text-violet-strong">{n}</span>
        <Icon className="size-4 text-clinical-strong" aria-hidden />
        <span className="min-w-0 flex-1 text-[12.5px]">{label}</span>
        <button type="button" disabled={disabled || act.isPending} onClick={() => act.mutate(action)} className={cn(btn, n === 4 ? "bg-white ring-1 ring-critical/50 text-critical-strong" : "bg-violet-strong text-white")}>
          {act.isPending && act.variables === action ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : null}
          {demo ? `As ${who === "gp" ? "GP" : "specialist"}: ` : ""}
          {action === "grant" ? "Grant access" : action === "withdraw" ? "Withdraw access" : "Request document"}
        </button>
      </li>
    );
  };

  return (
    <section id="referral" aria-labelledby="referral-title" className="lab-panel scroll-mt-24 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <span className="inline-flex items-center rounded-full bg-surface-lavender px-2 py-0.5 text-[10.5px] font-semibold uppercase tracking-wide text-violet-strong ring-1 ring-lavender/40">Synthetic scenario</span>
          <h2 id="referral-title" className="mt-2 flex items-center gap-2 text-[16px] font-semibold tracking-tight">
            <FileLock2 className="size-4 text-violet-strong" aria-hidden /> Consent &amp; Secure Referral
          </h2>
          <p className="max-w-2xl text-[12.5px] text-slate-strong">
            Each document request is evaluated on the server against the <strong>current</strong> grant — not a token claim — so a withdrawal applies to the very next
            request. This models CareShield&apos;s application access policy; it does not imply every Australian referral legally requires express consent.
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <label className="flex flex-col text-[11px] font-medium text-slate-strong">
            Referral
            <select value={refId} onChange={(e) => setRefId(e.target.value)} className="h-9 rounded-xl border border-line bg-white px-2 text-[12.5px] text-ink">
              {(referrals.data ?? []).map((r) => (
                <option key={r.id} value={r.id}>
                  {r.id} · {r.patient_id}
                </option>
              ))}
            </select>
          </label>
          {(demo || me.data?.roles.includes("referring_clinician")) && (
            <button type="button" onClick={() => act.mutate("create")} disabled={act.isPending} className={cn(btn, "bg-white ring-1 ring-line")}>
              {demo ? "As GP: " : ""}Create new referral
            </button>
          )}
        </div>
      </div>

      {referrals.isError ? (
        <ErrorState error={referrals.error} className="mt-4" />
      ) : detail.isPending ? (
        <LoadingRows rows={4} />
      ) : detail.isError ? (
        <ErrorState error={detail.error} className="mt-4" />
      ) : (
        <div className="mt-4 grid gap-4 xl:grid-cols-[1fr_1fr]">
          <div className="flex flex-col gap-3">
            <ol className="space-y-2" aria-label="Workflow steps">
              {step(1, "gp", "Grant the named specialist time-limited read access", "grant", Boolean(activeGrant))}
              {step(2, "specialist", "Specialist requests the referral document", "access", false)}
              {step(3, "gp", "Withdraw the specialist's access", "withdraw", !activeGrant)}
              {step(4, "specialist", "Specialist requests the document again", "access", false)}
            </ol>
            <div aria-live="polite" className="space-y-1.5">
              {outcomes.map((o, i) => (
                <p key={i} className={cn("flex items-start gap-1.5 text-[12.5px]", o.ok ? "text-success-strong" : "text-critical-strong")}>
                  {o.ok ? <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden /> : <CircleX className="mt-0.5 size-4 shrink-0" aria-hidden />}
                  {o.message}
                </p>
              ))}
            </div>
            <div className="rounded-2xl bg-porcelain/70 p-3 text-[12px] ring-1 ring-line">
              <p className="font-medium">Current access state</p>
              {detail.data.grants.length === 0 ? (
                <p className="text-slate-strong">No grants recorded.</p>
              ) : (
                <ul className="mt-1 space-y-0.5">
                  {detail.data.grants.map((g) => (
                    <li key={g.id} className="flex flex-wrap items-center gap-1.5">
                      <span className="lab-mono">{g.id}</span> → <span className="lab-mono">{g.grantee_id}</span>
                      <span className={cn("rounded-full px-1.5 py-0.5 text-[10.5px] font-semibold", g.status === "active" ? "bg-success-soft text-success-strong" : "bg-critical-soft text-critical-strong")}>{g.status}</span>
                    </li>
                  ))}
                </ul>
              )}
              <ul className="mt-2 list-disc space-y-0.5 pl-5 text-[11.5px] text-slate-strong">
                {detail.data.limitations.map((l) => (
                  <li key={l}>{l}</li>
                ))}
              </ul>
            </div>
          </div>

          <div className="flex flex-col gap-3">
            <div>
              <h3 className="mb-2 text-[13.5px] font-semibold">Consent &amp; Referral Timeline</h3>
              <ol aria-label="Consent and referral timeline" className="relative space-y-2 before:absolute before:left-[11px] before:top-1 before:bottom-1 before:w-px before:bg-line">
                {detail.data.events.map((e) => {
                  const denied = e.type === "access.denied" || e.type === "access.withdrawn";
                  return (
                    <li key={e.id} className="relative flex gap-3">
                      <span className="z-10 grid size-6 shrink-0 place-items-center rounded-full bg-white ring-1 ring-line">
                        {denied ? <CircleX className="size-3.5 text-critical-strong" aria-hidden /> : <ShieldCheck className="size-3.5 text-success-strong" aria-hidden />}
                      </span>
                      <div className="min-w-0 text-[12.5px]">
                        <p className="font-medium">{e.summary}</p>
                        <p className="text-[11px] text-slate-strong">
                          <span className="lab-mono">{e.type}</span> · {formatDateTime(e.occurred_at)} · <span className="lab-mono">{e.correlation_id}</span>
                        </p>
                      </div>
                      <ProvenanceBadge provenance={e.provenance} className="ml-auto self-start" />
                    </li>
                  );
                })}
              </ol>
              {detail.data.referral.case_id && (
                <a href={`/investigations/${detail.data.referral.case_id}`} className="mt-2 inline-flex text-[12.5px] font-medium text-violet-strong hover:underline">
                  Replay in the Evidence Theatre ({detail.data.referral.case_id}) →
                </a>
              )}
            </div>
            <FhirResources detail={detail.data} />
          </div>
        </div>
      )}
    </section>
  );
}

function FhirResources({ detail }: { detail: NonNullable<ReturnType<typeof useReferral>["data"]> }) {
  const [open, setOpen] = useState<string | null>(null);
  const r = detail.referral.resources;
  const list = [r.organization, r.requester, r.performer, r.patient, r.service_request, r.document_reference, ...r.consents];
  return (
    <div>
      <h3 className="mb-1 flex items-center gap-2 text-[13.5px] font-semibold">
        <FileJson className="size-4 text-violet-strong" aria-hidden /> FHIR R4 resources
      </h3>
      <p className="mb-2 text-[11.5px] text-slate-strong">Validated against the official HL7 FHIR R4 JSON Schema (structure only — not certified interoperability).</p>
      <ul className="space-y-1">
        {list.map((res) => {
          const v = detail.validation.find((x) => x.id === res.id && x.resourceType === res.resourceType);
          const key = `${res.resourceType}/${res.id}`;
          return (
            <li key={key} className="rounded-xl ring-1 ring-line">
              <button type="button" aria-expanded={open === key} onClick={() => setOpen(open === key ? null : key)} className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-[12px]">
                <span className="font-medium">{res.resourceType}</span>
                <span className="lab-mono truncate text-slate-strong">{res.id}</span>
                <span className={cn("ml-auto rounded-full px-1.5 py-0.5 text-[10.5px] font-semibold", v?.valid ? "bg-success-soft text-success-strong" : "bg-critical-soft text-critical-strong")}>{v?.valid ? "Schema valid" : "Invalid"}</span>
                <ChevronDown className={cn("size-3.5 transition-transform", open === key && "rotate-180")} aria-hidden />
              </button>
              {open === key && <pre className="lab-mono max-h-64 overflow-auto border-t border-line bg-porcelain/60 p-2 text-[10.5px]">{JSON.stringify(res, null, 2)}</pre>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
