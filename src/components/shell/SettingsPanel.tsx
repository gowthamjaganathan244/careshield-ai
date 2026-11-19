"use client";

import { CheckCircle2, CircleDashed, FlaskConical, PlugZap, UserRound } from "lucide-react";
import { useEnvironment, useMe } from "@/lib/api/hooks";
import { ErrorState, LoadingRows } from "@/components/ui/QueryState";
import { roleLabel } from "./IdentityBadge";

export function SettingsPanel() {
  const env = useEnvironment();
  const me = useMe();
  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_1.4fr]">
      <section aria-labelledby="identity" className="lab-panel p-5">
        <h2 id="identity" className="flex items-center gap-2 text-[16px] font-semibold">
          <UserRound className="size-4 text-violet-strong" aria-hidden /> Identity
        </h2>
        {me.isPending ? <LoadingRows rows={2} /> : me.isError ? <ErrorState error={me.error} /> : (
          <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-[12.5px]">
            <dt className="text-slate-strong">Name</dt><dd>{me.data.display_name}</dd>
            <dt className="text-slate-strong">Roles</dt><dd>{me.data.roles.map(roleLabel).join(", ")}</dd>
            <dt className="text-slate-strong">Organisation</dt><dd className="lab-mono">{me.data.org_id}</dd>
            <dt className="text-slate-strong">MFA</dt><dd>{me.data.mfa ? "Enrolled" : "Not enrolled"}</dd>
            <dt className="text-slate-strong">Authentication</dt><dd>{me.data.auth_method === "demo-synthetic" ? "Synthetic demo identity (local only)" : "Amazon Cognito"}</dd>
          </dl>
        )}
      </section>
      <section aria-labelledby="integrations" className="lab-panel p-5">
        <h2 id="integrations" className="flex items-center gap-2 text-[16px] font-semibold">
          <PlugZap className="size-4 text-violet-strong" aria-hidden /> AWS integrations
        </h2>
        {env.isPending ? <LoadingRows rows={4} /> : env.isError ? <ErrorState error={env.error} /> : (
          <>
            <p className="mt-1 text-[12.5px] text-slate-strong">
              Region <span className="lab-mono">{env.data.region}</span> · data mode <strong>{env.data.data_mode}</strong>
              {env.data.synthetic && " — integrations are not connected and are reported as not evaluated."}
            </p>
            <ul className="mt-3 divide-y divide-line">
              {env.data.integrations.map((i) => (
                <li key={i.key} className="flex items-start gap-2.5 py-2 text-[12.5px]">
                  {i.status === "connected" ? <CheckCircle2 className="mt-0.5 size-4 text-success-strong" aria-hidden /> : i.status === "synthetic_fixture" ? <FlaskConical className="mt-0.5 size-4 text-violet-strong" aria-hidden /> : <CircleDashed className="mt-0.5 size-4 text-slate" aria-hidden />}
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">{i.name}</p>
                    <p className="text-[11.5px] text-slate-strong">{i.detail}</p>
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
    </div>
  );
}
