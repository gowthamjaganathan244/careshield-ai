"use client";

import { FlaskConical, Globe2, Radio, TriangleAlert } from "lucide-react";
import { useEnvironment } from "@/lib/api/hooks";

/** Shows the real data mode and region — never a blanket "System Protected" claim. */
export function EnvironmentStatus() {
  const { data, isError, isPending } = useEnvironment();
  if (isPending) return <span className="h-8 w-44 animate-pulse rounded-full bg-surface-blue" aria-label="Loading environment" />;
  if (isError || !data)
    return (
      <span className="inline-flex h-8 items-center gap-1.5 rounded-full bg-warning-soft px-3 text-[12px] font-medium text-warning-strong">
        <TriangleAlert className="size-3.5" aria-hidden /> API unreachable
      </span>
    );
  return (
    <div className="flex items-center gap-2" aria-label="Environment status">
      <span className="hidden h-8 items-center gap-1.5 rounded-full bg-white px-3 text-[12px] font-medium text-slate-strong ring-1 ring-line lg:inline-flex">
        <Globe2 className="size-3.5" aria-hidden />
        <span className="lab-mono">{data.region}</span>
      </span>
      {data.synthetic ? (
        <span
          className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full bg-surface-lavender px-2.5 sm:px-3 text-[12px] font-medium text-violet-strong ring-1 ring-lavender/40"
          title="Local synthetic fixtures. AWS integrations are not connected in this mode."
        >
          <FlaskConical className="size-3.5" aria-hidden />
          <span className="sr-only sm:not-sr-only whitespace-nowrap">Synthetic demo</span>
        </span>
      ) : (
        <span className="inline-flex h-8 items-center gap-1.5 rounded-full bg-success-soft px-3 text-[12px] font-medium text-success-strong">
          <Radio className="size-3.5" aria-hidden /> Connected · {data.environment}
        </span>
      )}
    </div>
  );
}
