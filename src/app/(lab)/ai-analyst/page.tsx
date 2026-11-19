import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/PageHeader";

export const metadata: Metadata = { title: "AI Security Analyst" };

export default function Page() {
  return <PageHeader eyebrow="05 · Amazon Bedrock" title="AI Security Analyst" subtitle="A grounded investigator that answers only from authorised, redacted evidence." />;
}
