import type { Metadata } from "next";
import { Suspense } from "react";
import { DiscoveryWorkspace } from "@/components/discovery/DiscoveryWorkspace";
import { PageHeader } from "@/components/ui/PageHeader";
import { LoadingRows } from "@/components/ui/QueryState";

export const metadata: Metadata = { title: "Privacy Discovery" };

export default function DiscoveryPage() {
  return (
    <div className="mx-auto max-w-[1680px]">
      <PageHeader
        eyebrow="02 · Amazon Macie"
        title="Privacy Discovery"
        subtitle="Discover sensitive information in securely stored synthetic healthcare documents."
      />
      <Suspense fallback={<LoadingRows rows={6} label="Loading discovery workspace" />}>
        <DiscoveryWorkspace />
      </Suspense>
    </div>
  );
}
