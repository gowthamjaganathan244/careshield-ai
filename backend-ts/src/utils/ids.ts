import { randomUUID } from "node:crypto";

export const hex = (n: number) => randomUUID().replaceAll("-", "").slice(0, n);
export const newId = (prefix: string, n = 12) => `${prefix}-${hex(n)}`;
export const nowIso = () => new Date().toISOString();
