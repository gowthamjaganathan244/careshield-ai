import { ApiError } from "./errors";

export interface Page<T> {
  items: T[];
  next_cursor: string | null;
  total: number;
}

function decode(cursor: string | null | undefined): number {
  if (!cursor) return 0;
  let value: number;
  try {
    value = Number(Buffer.from(cursor, "base64url").toString("utf8"));
  } catch {
    value = Number.NaN;
  }
  if (!Number.isInteger(value) || value < 0 || !/^[A-Za-z0-9_=-]+$/.test(cursor)) throw new ApiError(400, "invalid_cursor", "Invalid pagination cursor");
  return value;
}

export function paginate<T>(items: T[], limit: number, cursor?: string | null): Page<T> {
  const start = decode(cursor);
  const next = start + limit;
  return {
    items: items.slice(start, next),
    next_cursor: next < items.length ? Buffer.from(String(next)).toString("base64url") : null,
    total: items.length,
  };
}
