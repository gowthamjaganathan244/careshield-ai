"use client";

import { useMe } from "@/lib/api/hooks";
import { cn } from "@/lib/cn";

const ROLE_LABEL: Record<string, string> = {
  security_admin: "Security Administrator",
  security_analyst: "Security Analyst",
  clinic_admin: "Clinic Administrator",
  referring_clinician: "Referring Clinician",
  specialist: "Specialist",
};

export function roleLabel(role: string): string {
  return ROLE_LABEL[role] ?? role;
}

function initials(name: string): string {
  return name
    .replace(/\(.*?\)/g, "")
    .replace(/^Dr\s+/, "")
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");
}

export function IdentityBadge({ compact }: { compact: boolean }) {
  const { data, isError } = useMe();
  const name = data?.display_name ?? (isError ? "Not signed in" : "…");
  const role = data?.roles[0] ? roleLabel(data.roles[0]) : "";
  return (
    <div
      className={cn("flex items-center gap-3 rounded-2xl px-2 py-1.5", compact && "justify-center px-0")}
      title={compact ? `${name}${role ? ` — ${role}` : ""}` : undefined}
    >
      <span
        aria-hidden
        className="grid size-8 shrink-0 place-items-center rounded-full bg-gradient-to-br from-lavender to-cyan text-[11px] font-semibold text-ink"
      >
        {data ? initials(data.display_name) : "–"}
      </span>
      {compact ? (
        <span className="sr-only">
          Signed in as {name} {role}
        </span>
      ) : (
        <span className="min-w-0 leading-tight">
          <span className="block truncate text-[12.5px] font-medium">{name}</span>
          <span className="block truncate text-[11px] text-slate-strong">{role}</span>
        </span>
      )}
    </div>
  );
}
