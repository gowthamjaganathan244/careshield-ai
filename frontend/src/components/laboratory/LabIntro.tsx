"use client";

import { Activity, Clock3, FlaskConical, Globe2, PlugZap } from "lucide-react";
import { useEnvironment } from "@/lib/api/hooks";
import { formatDateTime } from "@/lib/format";
import { ErrorState, Skeleton } from "@/components/ui/QueryState";

function Stat({ icon: Icon, label, value, hint }: { icon: typeof Globe2; label: string; value: string; hint?: string }) {
  return (
    <div className="flex min-w-0 items-start gap-3 rounded-2xl bg-white/80 px-4 py-3 ring-1 ring-line">
      <Icon className="mt-0.5 size-4 shrink-0 text-violet-strong" strokeWidth={1.75} aria-hidden />
      <div className="min-w-0">
        <p className="lab-eyebrow">{label}</p>
        <p className="truncate text-[13.5px] font-medium text-ink">{value}</p>
        {hint && <p className="text-[11.5px] text-slate-strong">{hint}</p>}
      </div>
    </div>
  );
}

/**
 * Environment facts only. Security health is never inferred from the UI loading:
 * each integration reports its own verified status from the backend.
 */
export function LabIntro() {
  const env = useEnvironment();
  if (env.isPending)
    return (
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-[74px]" />
        ))}
      </div>
    );
  if (env.isError) return <ErrorState error={env.error} onRetry={() => void env.refetch()} />;
  const d = env.data;
  const connected = d.integrations.filter((i) => i.status === "connected").length;
  const total = d.integrations.length;

  return (
    <section aria-label="Environment" className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <Stat icon={FlaskConical} label="Environment" value={d.organisation} hint={d.synthetic ? "Synthetic demonstration data" : d.environment} />
      <Stat icon={Globe2} label="AWS Region" value={d.region} hint="Sydney" />
      <Stat icon={Clock3} label="Data freshness" value={formatDateTime(d.data_freshness)} hint="Latest recorded event (AEST/AEDT)" />
      <Stat
        icon={d.synthetic ? Activity : PlugZap}
        label="Security integrations"
        value={d.synthetic ? "Not evaluated" : `${connected} of ${total} verified`}
        hint={d.synthetic ? "AWS services not connected in synthetic mode" : undefined}
      />
    </section>
  );
}
