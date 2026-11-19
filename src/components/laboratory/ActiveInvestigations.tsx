"use client";

import { ArrowUpRight } from "lucide-react";
import Link from "next/link";
import { useInvestigations } from "@/lib/api/hooks";
import { humanise, relativeTime } from "@/lib/format";
import { Pill, ProvenanceBadge } from "@/components/ui/badges";
import { EmptyState, ErrorState, LoadingRows } from "@/components/ui/QueryState";

const SOURCE: Record<string, string> = { macie: "Amazon Macie", guardduty: "GuardDuty", security_hub: "Security Hub", application: "Application" };

export function ActiveInvestigations({ limit }: { limit?: number }) {
  const cases = useInvestigations();
  return (
    <section aria-labelledby="active-investigations" className="lab-panel p-5">
      <div className="mb-3 flex items-center justify-between">
        <h2 id="active-investigations" className="text-[16px] font-semibold tracking-tight">
          Active investigations
        </h2>
        <Link href="/investigations" className="text-[12.5px] font-medium text-violet-strong hover:underline">
          All cases
        </Link>
      </div>
      {cases.isPending ? (
        <LoadingRows rows={3} label="Loading investigations" />
      ) : cases.isError ? (
        <ErrorState error={cases.error} onRetry={() => void cases.refetch()} />
      ) : cases.data.items.length === 0 ? (
        <EmptyState title="No investigations" />
      ) : (
        <div className="-mx-2 overflow-x-auto">
          <table className="w-full min-w-[640px] border-separate border-spacing-0 text-left text-[12.5px]">
            <thead>
              <tr className="text-[11px] uppercase tracking-wide text-slate-strong">
                {["Case", "Specimen", "Source", "Priority", "Owner", "State", "Last activity"].map((h) => (
                  <th key={h} scope="col" className="px-2 pb-2 font-semibold">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {cases.data.items.slice(0, limit).map(({ investigation: c, owner_name, specimen_filename }) => (
                <tr key={c.id} className="group">
                  <td className="border-t border-line px-2 py-2.5">
                    <Link href={`/investigations/${c.id}`} className="lab-mono inline-flex items-center gap-1 font-medium text-violet-strong hover:underline">
                      {c.id} <ArrowUpRight className="size-3 opacity-0 transition group-hover:opacity-100" aria-hidden />
                    </Link>
                    <ProvenanceBadge provenance={c.provenance} className="ml-2 align-middle" />
                  </td>
                  <td className="border-t border-line px-2 py-2.5">{specimen_filename ?? "—"}</td>
                  <td className="border-t border-line px-2 py-2.5">{SOURCE[c.finding_source] ?? c.finding_source}</td>
                  <td className="border-t border-line px-2 py-2.5">
                    <Pill className="lab-mono uppercase" >{c.priority}</Pill>
                  </td>
                  <td className="border-t border-line px-2 py-2.5">{owner_name.replace(" (synthetic)", "")}</td>
                  <td className="border-t border-line px-2 py-2.5">{humanise(c.state)}</td>
                  <td className="border-t border-line px-2 py-2.5 text-slate-strong">
                    <time dateTime={c.last_activity_at}>{relativeTime(c.last_activity_at)}</time>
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
