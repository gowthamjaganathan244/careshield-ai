import { z } from "zod";
import { ApiErrorBody } from "./schemas";

export const API_BASE_URL = (process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://127.0.0.1:8787").replace(/\/$/, "");

/** Demo identities exist only in the backend's synthetic mode (rejected otherwise). */
export const DEMO_USER_KEY = "careshield.demoUser";
export const DEFAULT_DEMO_USER = "u-analyst";

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly correlationId?: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export function getDemoUser(): string {
  try {
    return window.localStorage.getItem(DEMO_USER_KEY) ?? DEFAULT_DEMO_USER;
  } catch {
    return DEFAULT_DEMO_USER;
  }
}

function newCorrelationId(): string {
  const rand = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : String(Date.now());
  return `web-${rand}`;
}

/** asUser: synthetic demo mode only — the backend ignores this header when Cognito authentication is enabled. */
type RequestOptions = { method?: "GET" | "POST" | "PATCH" | "DELETE"; body?: unknown; signal?: AbortSignal; asUser?: string };

export async function apiRequest<T extends z.ZodType>(
  path: string,
  schema: T,
  { method = "GET", body, signal, asUser }: RequestOptions = {},
): Promise<z.infer<T>> {
  let res: Response;
  try {
    res = await fetch(`${API_BASE_URL}${path}`, {
      method,
      signal,
      headers: {
        "Content-Type": "application/json",
        "X-Correlation-Id": newCorrelationId(),
        "X-CareShield-Demo-User": asUser ?? getDemoUser(),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: "no-store",
    });
  } catch (err) {
    if ((err as Error).name === "AbortError") throw err;
    throw new ApiError(0, "network_unavailable", "The CareShield API could not be reached.");
  }

  const json: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const parsed = ApiErrorBody.safeParse(json);
    if (parsed.success) {
      const e = parsed.data.error;
      throw new ApiError(res.status, e.code, e.message, e.correlation_id);
    }
    throw new ApiError(res.status, "http_error", `Request failed (${res.status})`);
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) {
    throw new ApiError(res.status, "invalid_response", "The API returned data in an unexpected shape.");
  }
  return parsed.data;
}
