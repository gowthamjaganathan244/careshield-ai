import type { Metadata } from "next";
import { ActiveInvestigations } from "@/components/laboratory/ActiveInvestigations";
import { PageHeader } from "@/components/ui/PageHeader";

export const metadata: Metadata = { title: "Specimen Investigation" };

export default function InvestigationsPage() {
  return (
    <div className="mx-auto max-w-[1680px]">
      <PageHeader
        eyebrow="03 · Evidence Theatre"
        title="Specimen Investigation"
        subtitle="Open an investigation to examine its specimen, evidence and recorded events."
      />
      <ActiveInvestigations />
    </div>
  );
}
