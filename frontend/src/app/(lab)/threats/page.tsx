import type { Metadata } from "next";
import { ThreatWorkspace } from "@/components/threats/ThreatWorkspace";
import { PageHeader } from "@/components/ui/PageHeader";

export const metadata: Metadata = { title: "Threat Intelligence" };

export default function ThreatsPage() {
  return (
    <div className="mx-auto max-w-[1680px]">
      <PageHeader
        eyebrow="04 · GuardDuty · Security Hub"
        title="Threat Intelligence"
        subtitle="Understand security findings and their relationships to healthcare data."
      />
      <ThreatWorkspace />
    </div>
  );
}
