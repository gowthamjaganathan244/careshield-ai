import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/PageHeader";

export const metadata: Metadata = { title: "Specimen Investigation" };

export default function Page() {
  return <PageHeader eyebrow="03 · Evidence Theatre" title="Specimen Investigation" subtitle="Open an investigation to examine its specimen, evidence and recorded events." />;
}
