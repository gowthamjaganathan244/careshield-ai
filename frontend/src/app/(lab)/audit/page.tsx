import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/PageHeader";

export const metadata: Metadata = { title: "Audit & Compliance" };

export default function Page() {
  return <PageHeader eyebrow="06 · Evidence" title="Audit & Compliance" subtitle="Security evidence, investigation history, access decisions and privacy-control mappings." />;
}
