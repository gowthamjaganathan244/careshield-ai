import type { Metadata } from "next";
import { SettingsPanel } from "@/components/shell/SettingsPanel";
import { PageHeader } from "@/components/ui/PageHeader";

export const metadata: Metadata = { title: "Settings" };

export default function SettingsPage() {
  return (
    <div className="mx-auto max-w-[1400px]">
      <PageHeader eyebrow="Settings" title="Settings" subtitle="Environment, identity and integration status." />
      <SettingsPanel />
    </div>
  );
}
