import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/PageHeader";

export const metadata: Metadata = { title: "The Privacy Laboratory" };

export default function Page() {
  return <PageHeader eyebrow="01 · Overview" title="The Privacy Laboratory" subtitle="Investigate, understand and protect sensitive healthcare information." />;
}
