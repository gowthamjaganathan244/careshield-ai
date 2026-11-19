import { AlertOctagon, AlertTriangle, CircleDot, FlaskConical, Info, Radio, ShieldAlert, TestTube2, Workflow } from "lucide-react";
import type { Provenance, Severity } from "@/lib/api/schemas";
import { cn } from "@/lib/cn";

const SEVERITY: Record<Severity, { label: string; cls: string; Icon: typeof Info }> = {
  informational: { label: "Informational", cls: "bg-surface-blue text-clinical-strong", Icon: Info },
  low: { label: "Low", cls: "bg-success-soft text-success-strong", Icon: CircleDot },
  medium: { label: "Medium", cls: "bg-warning-soft text-warning-strong", Icon: AlertTriangle },
  high: { label: "High", cls: "bg-critical-soft text-critical-strong", Icon: ShieldAlert },
  critical: { label: "Critical", cls: "bg-critical-soft text-critical-strong ring-1 ring-critical/40", Icon: AlertOctagon },
};

/** Severity is always conveyed by icon + text, never colour alone. */
export function SeverityBadge({ severity, prefix, className }: { severity: Severity; prefix?: string; className?: string }) {
  const s = SEVERITY[severity];
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11.5px] font-medium", s.cls, className)}>
      <s.Icon className="size-3.5" strokeWidth={2} aria-hidden />
      {prefix ? `${prefix} ` : ""}
      {s.label}
    </span>
  );
}

const PROVENANCE: Record<Provenance, { label: string; cls: string; Icon: typeof Info; title: string }> = {
  live_aws: { label: "Live AWS", cls: "bg-success-soft text-success-strong", Icon: Radio, title: "Returned by a real AWS API" },
  aws_sample: { label: "AWS sample", cls: "bg-warning-soft text-warning-strong", Icon: TestTube2, title: "AWS-generated sample finding" },
  synthetic_fixture: {
    label: "Synthetic fixture",
    cls: "bg-surface-lavender text-violet-strong",
    Icon: FlaskConical,
    title: "Deterministic local demonstration data — not live evidence",
  },
  application: { label: "Application", cls: "bg-surface-blue text-clinical-strong", Icon: Workflow, title: "Recorded by CareShield at runtime" },
};

export function ProvenanceBadge({ provenance, className }: { provenance: Provenance; className?: string }) {
  const p = PROVENANCE[provenance];
  return (
    <span
      title={p.title}
      className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium", p.cls, className)}
    >
      <p.Icon className="size-3" strokeWidth={2} aria-hidden />
      {p.label}
    </span>
  );
}

export function Pill({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-full bg-porcelain px-2 py-0.5 text-[11.5px] font-medium text-slate-strong ring-1 ring-line", className)}>
      {children}
    </span>
  );
}
