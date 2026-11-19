"use client";

import { CalendarClock } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { ClassificationJobs } from "./ClassificationJobs";
import { CustomIdentifierPanel } from "./CustomIdentifierPanel";
import { FindingsTable } from "./FindingsTable";
import { SpecimenDock } from "./SpecimenDock";

export function DiscoveryWorkspace() {
  const specimen = useSearchParams().get("specimen");
  return (
    <div className="flex flex-col gap-5">
      <div className="grid gap-5 xl:grid-cols-[1fr_1.4fr]">
        <SpecimenDock />
        <ClassificationJobs preselect={specimen} />
      </div>
      <FindingsTable initialSpecimen={specimen} />
      <div className="grid gap-5 lg:grid-cols-[1.4fr_1fr]">
        <CustomIdentifierPanel />
        <section aria-labelledby="scan-scheduling" className="lab-panel p-5">
          <h2 id="scan-scheduling" className="flex items-center gap-2 text-[16px] font-semibold tracking-tight">
            <CalendarClock className="size-4 text-violet-strong" aria-hidden /> Scan scheduling
          </h2>
          <p className="mt-2 text-[12.5px] text-slate-strong">
            Budget-conscious default: <strong className="text-ink">on-demand, targeted jobs only</strong>. Each job is scoped to the selected
            specimens&apos; private prefixes with 100% sampling.
          </p>
          <ul className="mt-3 list-disc space-y-1 pl-5 text-[12.5px] text-slate-strong">
            <li>Macie bills per GB of data inspected plus per-bucket monitoring; keep synthetic volumes small.</li>
            <li>Scheduled (recurring) jobs are not enabled. Enable them only after reviewing cost and finding-retention settings.</li>
            <li>Macie retains findings for 90 days; CareShield stores normalised copies for case history.</li>
          </ul>
        </section>
      </div>
    </div>
  );
}
