import type { Metadata } from "next";
import { Suspense } from "react";
import { EvidenceTheatre } from "@/components/theatre/EvidenceTheatre";
import { Skeleton } from "@/components/ui/QueryState";

export const metadata: Metadata = { title: "Evidence Theatre" };

async function Theatre({ params }: { params: Promise<{ caseId: string }> }) {
  const { caseId } = await params;
  return <EvidenceTheatre caseId={decodeURIComponent(caseId)} />;
}

export default function InvestigationPage({ params }: PageProps<"/investigations/[caseId]">) {
  return (
    <Suspense fallback={<Skeleton className="h-[600px] w-full" />}>
      <Theatre params={params} />
    </Suspense>
  );
}
