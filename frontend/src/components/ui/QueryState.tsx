"use client";

import { CloudOff, Inbox, Lock, RotateCw } from "lucide-react";
import type { ReactNode } from "react";
import { ApiError } from "@/lib/api/client";
import { cn } from "@/lib/cn";

export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cn("animate-pulse rounded-xl bg-surface-blue/80", className)} />;
}

export function LoadingRows({ rows = 3, label = "Loading" }: { rows?: number; label?: string }) {
  return (
    <div role="status" aria-label={label} className="flex flex-col gap-2">
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} className="h-10 w-full" />
      ))}
    </div>
  );
}

export function ErrorState({ error, onRetry, className }: { error: unknown; onRetry?: () => void; className?: string }) {
  const api = error instanceof ApiError ? error : null;
  const denied = api && (api.status === 401 || api.status === 403);
  const Icon = denied ? Lock : CloudOff;
  const title = denied
    ? "You are not authorised to view this"
    : api?.code === "network_unavailable"
      ? "CareShield API unavailable"
      : "Something went wrong";
  return (
    <div role="alert" className={cn("flex flex-col items-start gap-2 rounded-2xl border border-line bg-porcelain/70 p-4", className)}>
      <div className="flex items-center gap-2 text-[13px] font-medium">
        <Icon className="size-4 text-critical-strong" aria-hidden />
        {title}
      </div>
      <p className="text-[12.5px] text-slate-strong">
        {api?.message ?? "The request could not be completed."}
        {api?.correlationId && <span className="lab-mono ml-1 text-slate">({api.correlationId})</span>}
      </p>
      {onRetry && !denied && (
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1 text-[12px] font-medium ring-1 ring-line hover:ring-line-strong"
        >
          <RotateCw className="size-3.5" aria-hidden /> Retry
        </button>
      )}
    </div>
  );
}

export function EmptyState({ title, children, icon }: { title: string; children?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-line-strong p-6 text-center">
      {icon ?? <Inbox className="size-5 text-slate" aria-hidden />}
      <p className="text-[13px] font-medium">{title}</p>
      {children && <div className="text-[12.5px] text-slate-strong">{children}</div>}
    </div>
  );
}
