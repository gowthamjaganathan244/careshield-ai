import { ArrowRight, FileLock2, History } from "lucide-react";
import Link from "next/link";

/** Entry point to the flagship synthetic scenario. */
export function ReferralShortcut() {
  return (
    <section
      aria-labelledby="referral-shortcut"
      className="relative overflow-hidden rounded-[var(--radius-panel)] border border-lavender/40 bg-gradient-to-br from-surface-lavender via-white to-surface-blue p-5 shadow-[var(--shadow-panel)]"
    >
      <span className="inline-flex items-center gap-1 rounded-full bg-white/80 px-2 py-0.5 text-[10.5px] font-semibold uppercase tracking-wide text-violet-strong ring-1 ring-lavender/40">
        Synthetic scenario
      </span>
      <h2 id="referral-shortcut" className="mt-3 flex items-center gap-2 text-[17px] font-semibold tracking-tight">
        <FileLock2 className="size-4 text-violet-strong" aria-hidden /> Consent &amp; Secure Referral
      </h2>
      <p className="mt-1 text-[12.5px] text-slate-strong">
        A GP shares a referral with a specialist, access is later withdrawn, and the next request is evaluated against the current grant and denied.
      </p>
      <div className="mt-4 flex flex-wrap gap-2">
        <Link
          href="/investigations/CS-2026-0142"
          className="inline-flex items-center gap-1.5 rounded-full bg-violet-strong px-3.5 py-2 text-[12.5px] font-medium text-white shadow-sm hover:bg-[#4c3baf]"
        >
          Open investigation <ArrowRight className="size-3.5" aria-hidden />
        </Link>
        <Link
          href="/audit#referral"
          className="inline-flex items-center gap-1.5 rounded-full bg-white px-3.5 py-2 text-[12.5px] font-medium text-ink ring-1 ring-line hover:ring-line-strong"
        >
          <History className="size-3.5" aria-hidden /> Audit timeline
        </Link>
      </div>
    </section>
  );
}
