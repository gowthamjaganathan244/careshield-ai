import type { Metadata } from "next";
import { AuditWorkspace } from "@/components/audit/AuditWorkspace";
import { PageHeader } from "@/components/ui/PageHeader";

export const metadata: Metadata = { title: "Audit & Compliance" };

export default function AuditPage() {
  return (
    <div className="mx-auto max-w-[1680px]">
      <PageHeader
        eyebrow="06 · Evidence"
        title="Audit & Compliance"
        subtitle="Security evidence, investigation history, access decisions, a synthetic referral workflow and privacy-control mappings."
      />
      <AuditWorkspace />
    </div>
  );
}
