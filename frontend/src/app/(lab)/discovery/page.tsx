import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/PageHeader";

export const metadata: Metadata = { title: "Privacy Discovery" };

export default function Page() {
  return <PageHeader eyebrow="02 · Amazon Macie" title="Privacy Discovery" subtitle="Discover sensitive information in securely stored synthetic healthcare documents." />;
}
