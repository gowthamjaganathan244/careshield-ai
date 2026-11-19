import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/PageHeader";

export const metadata: Metadata = { title: "Threat Intelligence" };

export default function Page() {
  return <PageHeader eyebrow="04 · GuardDuty · Security Hub" title="Threat Intelligence" subtitle="Understand security findings and their relationships to healthcare data." />;
}
