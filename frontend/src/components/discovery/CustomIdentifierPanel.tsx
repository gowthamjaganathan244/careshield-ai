"use client";

import { useMutation } from "@tanstack/react-query";
import { Beaker, Loader2 } from "lucide-react";
import { useState } from "react";
import { apiRequest } from "@/lib/api/client";
import { useCustomIdentifiers } from "@/lib/api/hooks";
import { IdentifierTestResult } from "@/lib/api/schemas";
import { ProvenanceBadge } from "@/components/ui/badges";
import { ErrorState, LoadingRows } from "@/components/ui/QueryState";

export const TEST_CASES = [
  { label: "Positive", text: "Clinic ref CSMED-123456 for specialist review", expect: 1 },
  { label: "No keyword", text: "Order CSMED-123456 dispatched", expect: 0 },
  { label: "Boundary", text: "Part code XCSMED-1234567", expect: 0 },
  { label: "Near-miss", text: "Medical reference CSM-123456", expect: 0 },
];

export function CustomIdentifierPanel() {
  const ids = useCustomIdentifiers();
  const [text, setText] = useState(TEST_CASES[0]!.text);
  const cid = ids.data?.[0];
  const test = useMutation({
    mutationFn: (sample: string) =>
      apiRequest(`/api/custom-identifiers/${cid!.id}/test`, IdentifierTestResult, { method: "POST", body: { sample_text: sample } }),
  });

  return (
    <section aria-labelledby="custom-identifier" className="lab-panel p-5">
      <h2 id="custom-identifier" className="flex items-center gap-2 text-[16px] font-semibold tracking-tight">
        <Beaker className="size-4 text-violet-strong" aria-hidden /> Custom identifier
      </h2>
      {ids.isPending ? (
        <LoadingRows rows={2} />
      ) : ids.isError ? (
        <ErrorState error={ids.error} />
      ) : !cid ? null : (
        <>
          <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-[12.5px]">
            <dt className="text-slate-strong">Name</dt>
            <dd className="font-medium">{cid.name}</dd>
            <dt className="text-slate-strong">Pattern</dt>
            <dd className="lab-mono">{cid.regex}</dd>
            <dt className="text-slate-strong">Keywords</dt>
            <dd>{cid.keywords.join(", ")}</dd>
            <dt className="text-slate-strong">Match distance</dt>
            <dd>{cid.maximum_match_distance} characters</dd>
            <dt className="text-slate-strong">Macie ID</dt>
            <dd className="lab-mono">{cid.provider_identifier_id ?? "Not created in Macie (synthetic mode)"}</dd>
          </dl>
          <p className="mt-2 text-[11.5px] text-slate-strong">{cid.description}</p>
          <ProvenanceBadge provenance={cid.provenance} className="mt-2" />

          <form
            className="mt-4"
            onSubmit={(e) => {
              e.preventDefault();
              test.mutate(text);
            }}
          >
            <label htmlFor="cid-sample" className="text-[12px] font-medium text-slate-strong">
              Detection test (synthetic text only)
            </label>
            <div className="mt-1 flex flex-wrap gap-1.5">
              {TEST_CASES.map((t) => (
                <button
                  key={t.label}
                  type="button"
                  onClick={() => setText(t.text)}
                  className="rounded-full bg-porcelain px-2.5 py-1 text-[11.5px] ring-1 ring-line hover:ring-line-strong"
                >
                  {t.label}
                </button>
              ))}
            </div>
            <textarea
              id="cid-sample"
              value={text}
              maxLength={1000}
              onChange={(e) => setText(e.target.value)}
              rows={2}
              className="mt-2 w-full rounded-xl border border-line bg-white p-2.5 text-[12.5px] focus:border-lavender focus:outline-none focus:ring-2 focus:ring-lavender/40"
            />
            <button
              type="submit"
              disabled={!text.trim() || test.isPending}
              className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-white px-3.5 py-1.5 text-[12.5px] font-medium ring-1 ring-line hover:ring-line-strong disabled:opacity-50"
            >
              {test.isPending && <Loader2 className="size-3.5 animate-spin" aria-hidden />} Run test
            </button>
          </form>
          <div aria-live="polite" className="mt-3">
            {test.isError && <ErrorState error={test.error} />}
            {test.data && (
              <div className="rounded-2xl bg-porcelain/70 p-3 text-[12.5px] ring-1 ring-line">
                <p className="font-medium">
                  {test.data.match_count} match{test.data.match_count === 1 ? "" : "es"} ·{" "}
                  {test.data.engine === "amazon_macie" ? "Amazon Macie" : "Local regex preview"}
                </p>
                <p className="text-slate-strong">Keyword present: {test.data.keyword_present ? "yes" : "no"}</p>
                {test.data.matches_masked.length > 0 && (
                  <p className="lab-mono text-slate-strong">Pattern hits: {test.data.matches_masked.join(", ")}</p>
                )}
                <p className="mt-1 text-[11.5px] text-slate">{test.data.note}</p>
              </div>
            )}
          </div>
        </>
      )}
    </section>
  );
}
