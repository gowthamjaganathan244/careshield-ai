"use client";

import { useQueryClient } from "@tanstack/react-query";
import { UserRoundCog } from "lucide-react";
import { DEFAULT_DEMO_USER, DEMO_USER_KEY } from "@/lib/api/client";
import { useEnvironment } from "@/lib/api/hooks";
import { useStoredValue } from "@/lib/useStoredValue";

export const DEMO_IDENTITIES = [
  { id: "u-secadmin", label: "Security Administrator" },
  { id: "u-analyst", label: "Security Analyst" },
  { id: "u-clinicadmin", label: "Clinic Administrator" },
  { id: "u-gp", label: "Referring Clinician (GP)" },
  { id: "u-specialist", label: "Specialist" },
  { id: "u-outsider", label: "Other organisation" },
] as const;

/** Only rendered when the backend reports demo authentication (synthetic mode). */
export function IdentitySwitcher() {
  const env = useEnvironment();
  const qc = useQueryClient();
  const [value, setValue] = useStoredValue(DEMO_USER_KEY, DEFAULT_DEMO_USER);

  if (env.data?.auth_mode !== "demo") return null;
  return (
    <label className="inline-flex h-8 items-center gap-1.5 rounded-full bg-white pl-3 pr-1 text-[12px] text-slate-strong ring-1 ring-line">
      <UserRoundCog className="size-3.5" aria-hidden />
      <span className="sr-only">Demo identity</span>
      <select
        value={value}
        onChange={(e) => {
          setValue(e.target.value);
          void qc.invalidateQueries();
        }}
        className="h-7 max-w-[7.5rem] truncate rounded-full bg-transparent pr-1 text-[12px] font-medium text-ink focus:outline-none sm:max-w-none"
      >
        {DEMO_IDENTITIES.map((i) => (
          <option key={i.id} value={i.id}>
            {i.label}
          </option>
        ))}
      </select>
    </label>
  );
}
