import type { ReactNode } from "react";

export function PageHeader({
  eyebrow,
  title,
  subtitle,
  actions,
}: {
  eyebrow: string;
  title: string;
  subtitle?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-4 pt-2">
      <div className="min-w-0">
        <p className="lab-eyebrow">{eyebrow}</p>
        <h1 className="mt-1 text-[26px] font-semibold tracking-tight text-ink md:text-[30px]">{title}</h1>
        {subtitle && <p className="mt-1 max-w-2xl text-[14px] text-slate-strong">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
