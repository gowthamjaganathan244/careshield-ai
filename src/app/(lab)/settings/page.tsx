import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/PageHeader";

export const metadata: Metadata = { title: "Settings" };

export default function Page() {
  return <PageHeader eyebrow="Settings" title="Settings" subtitle="Environment, identity and integration status." />;
}
