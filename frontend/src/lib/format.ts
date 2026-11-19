const dateTime = new Intl.DateTimeFormat("en-AU", {
  day: "2-digit",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Australia/Sydney",
});
const timeOnly = new Intl.DateTimeFormat("en-AU", {
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  timeZone: "Australia/Sydney",
});

/** Formats timestamps in Sydney time (AEST/AEDT) for the Australian context. */
export function formatDateTime(iso: string | null | undefined): string {
  return iso ? dateTime.format(new Date(iso)) : "—";
}

export function formatTime(iso: string | null | undefined): string {
  return iso ? timeOnly.format(new Date(iso)) : "—";
}

export function relativeTime(iso: string | null | undefined, now: number = Date.now()): string {
  if (!iso) return "—";
  const diff = Math.round((now - new Date(iso).getTime()) / 60000);
  if (Math.abs(diff) < 1) return "just now";
  if (Math.abs(diff) < 60) return `${diff} min ago`;
  const h = Math.round(diff / 60);
  if (Math.abs(h) < 48) return `${h} h ago`;
  return `${Math.round(h / 24)} d ago`;
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

export const STATUS_LABEL: Record<string, string> = {
  not_scanned: "Not scanned",
  pending: "Pending",
  running: "Classifying",
  classified: "Classified",
  no_findings: "No findings",
  unsupported: "Unsupported format",
  failed: "Failed",
  open: "Open",
  triage: "Triage",
  in_review: "In review",
  contained: "Contained",
  closed: "Closed",
};

export function humanise(s: string): string {
  return STATUS_LABEL[s] ?? s.replace(/[_.]/g, " ");
}
