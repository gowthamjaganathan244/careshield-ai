"use client";

import { Bot, Cloud, Fingerprint, Radar, ScanSearch, UserCheck, Workflow, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useRecentEvents } from "@/lib/api/hooks";
import { formatDateTime } from "@/lib/format";
import { ProvenanceBadge } from "@/components/ui/badges";
import { EmptyState, ErrorState, LoadingRows } from "@/components/ui/QueryState";

export const EVENT_SOURCE: Record<string, { label: string; Icon: LucideIcon }> = {
  application: { label: "Application", Icon: Workflow },
  macie: { label: "Amazon Macie", Icon: ScanSearch },
  eventbridge: { label: "EventBridge", Icon: Cloud },
  cloudtrail: { label: "CloudTrail", Icon: Fingerprint },
  guardduty: { label: "GuardDuty", Icon: Radar },
  security_hub: { label: "Security Hub", Icon: Fingerprint },
  bedrock: { label: "Amazon Bedrock", Icon: Bot },
  reviewer: { label: "Reviewer", Icon: UserCheck },
};

export function RecentEvents() {
  const events = useRecentEvents();
  return (
    <section aria-labelledby="recent-events" className="lab-panel p-5">
      <h2 id="recent-events" className="mb-3 text-[16px] font-semibold tracking-tight">
        Recent security events
      </h2>
      {events.isPending ? (
        <LoadingRows rows={4} label="Loading events" />
      ) : events.isError ? (
        <ErrorState error={events.error} onRetry={() => void events.refetch()} />
      ) : events.data.items.length === 0 ? (
        <EmptyState title="No events recorded" />
      ) : (
        <ol className="relative space-y-3 before:absolute before:left-[13px] before:top-2 before:bottom-2 before:w-px before:bg-line">
          {events.data.items.map((e) => {
            const src = EVENT_SOURCE[e.source] ?? { label: e.source, Icon: Workflow };
            return (
              <li key={e.id} className="relative flex gap-3">
                <span className="z-10 grid size-7 shrink-0 place-items-center rounded-full bg-white ring-1 ring-line">
                  <src.Icon className="size-3.5 text-violet-strong" aria-hidden />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[12.5px] font-medium text-ink">{e.summary}</p>
                  <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-slate-strong">
                    <span>{src.label}</span>
                    <time dateTime={e.occurred_at}>{formatDateTime(e.occurred_at)}</time>
                    <span className="lab-mono" title="Correlation ID">
                      {e.correlation_id}
                    </span>
                    {e.case_id && (
                      <Link href={`/investigations/${e.case_id}`} className="lab-mono text-violet-strong hover:underline">
                        {e.case_id}
                      </Link>
                    )}
                    <ProvenanceBadge provenance={e.provenance} />
                  </p>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
