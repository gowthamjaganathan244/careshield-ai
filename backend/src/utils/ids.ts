import { randomUUID } from "node:crypto";

export const hex = (n: number) => randomUUID().replaceAll("-", "").slice(0, n);
export const newId = (prefix: string, n = 12) => `${prefix}-${hex(n)}`;

let last = 0;
/**
 * Strictly monotonic ISO timestamps within a process, so events recorded in sequence
 * (e.g. access withdrawn → access denied) never share a timestamp and replay in order.
 */
export function nowIso(): string {
  const t = Math.max(Date.now(), last + 1);
  last = t;
  return new Date(t).toISOString();
}
