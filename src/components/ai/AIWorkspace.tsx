"use client";

import { Bot, FlaskConical } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { cn } from "@/lib/cn";
import { AIInvestigator } from "./AIInvestigator";
import { SecurityLab } from "./SecurityLab";

const TABS = [
  { key: "investigator", label: "AI Investigator", Icon: Bot },
  { key: "lab", label: "AI Security Laboratory", Icon: FlaskConical },
] as const;

export function AIWorkspace() {
  const params = useSearchParams();
  const [tab, setTab] = useState<(typeof TABS)[number]["key"]>(params.get("tab") === "lab" ? "lab" : "investigator");
  return (
    <div className="flex flex-col gap-4">
      <div role="tablist" aria-label="AI Security Analyst" className="flex w-fit gap-1.5 rounded-2xl bg-white/80 p-1.5 ring-1 ring-line">
        {TABS.map((t) => (
          <button
            key={t.key}
            role="tab"
            id={`ai-tab-${t.key}`}
            aria-selected={tab === t.key}
            aria-controls={`ai-panel-${t.key}`}
            tabIndex={tab === t.key ? 0 : -1}
            onClick={() => setTab(t.key)}
            onKeyDown={(e) => {
              if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
                const next = tab === "investigator" ? "lab" : "investigator";
                setTab(next);
                document.getElementById(`ai-tab-${next}`)?.focus();
              }
            }}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-[12.5px] font-medium transition-colors duration-150",
              tab === t.key ? "bg-surface-lavender text-violet-strong ring-1 ring-lavender/50" : "text-slate-strong hover:text-ink",
            )}
          >
            <t.Icon className="size-4" aria-hidden /> {t.label}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`ai-panel-${tab}`} aria-labelledby={`ai-tab-${tab}`}>
        {tab === "investigator" ? <AIInvestigator initialCase={params.get("case")} /> : <SecurityLab />}
      </div>
    </div>
  );
}
