import type { Metadata } from "next";
import { ActiveInvestigations } from "@/components/laboratory/ActiveInvestigations";
import { LabIntro } from "@/components/laboratory/LabIntro";
import { PrivacyRiskMap } from "@/components/laboratory/PrivacyRiskMap";
import { RecentEvents } from "@/components/laboratory/RecentEvents";
import { ReferralShortcut } from "@/components/laboratory/ReferralShortcut";
import { SpecimenTheatre } from "@/components/laboratory/SpecimenTheatre";
import { PageHeader } from "@/components/ui/PageHeader";

export const metadata: Metadata = { title: "Laboratory Overview" };

export default function LaboratoryPage() {
  return (
    <div className="mx-auto flex max-w-[1680px] flex-col gap-5">
      <PageHeader
        eyebrow="01 · Overview"
        title="The Privacy Laboratory"
        subtitle="Investigate, understand and protect sensitive healthcare information."
      />
      <LabIntro />
      <div className="grid gap-5 2xl:grid-cols-[1fr_380px]">
        <SpecimenTheatre />
        <ReferralShortcut />
      </div>
      <PrivacyRiskMap />
      <div className="grid gap-5 xl:grid-cols-[1.4fr_1fr]">
        <ActiveInvestigations />
        <RecentEvents />
      </div>
    </div>
  );
}
