import type { Metadata } from "next";
import { Suspense } from "react";
import { AIWorkspace } from "@/components/ai/AIWorkspace";
import { PageHeader } from "@/components/ui/PageHeader";
import { LoadingRows } from "@/components/ui/QueryState";

export const metadata: Metadata = { title: "AI Security Analyst" };

export default function AIAnalystPage() {
  return (
    <div className="mx-auto max-w-[1760px]">
      <PageHeader
        eyebrow="05 · Amazon Bedrock"
        title="AI Security Analyst"
        subtitle="A grounded investigator that answers only from authorised, redacted evidence."
      />
      <Suspense fallback={<LoadingRows rows={6} label="Loading AI workspace" />}>
        <AIWorkspace />
      </Suspense>
    </div>
  );
}
