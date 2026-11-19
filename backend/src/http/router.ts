/**
 * Minimal, dependency-free HTTP router for API Gateway HTTP API (payload v2).
 * - Correlation IDs, security headers, CORS and a safe error envelope.
 * - Zod validation of bodies and query strings.
 */
import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from "aws-lambda";
import { z, ZodError, type ZodType } from "zod";
import type { Store } from "../data/store";
import type { Model } from "../ai/bedrock";
import type { Adapters } from "../services/adapters";
import { resolvePrincipal, type Principal } from "../security/auth";
import { Authoriser } from "../security/authz";
import type { Settings } from "../utils/config";
import { ApiError } from "../utils/errors";
import { hex } from "../utils/ids";

export type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export interface AppDeps {
  settings: Settings;
  store: Store;
  authz: Authoriser;
  adapters: Adapters;
  model: Model;
}

export interface Request {
  method: Method;
  path: string;
  params: Record<string, string>;
  query: Record<string, string>;
  headers: Record<string, string>;
  body: string | null;
  rawBody: Buffer | null;
  correlationId: string;
  baseUrl: string;
  claims?: Record<string, unknown>;
}

export interface Response {
  status: number;
  body?: unknown;
  headers?: Record<string, string>;
}

/** Explicit HTTP reply (status/headers); any other return value is serialised with the route's default status. */
export class Reply implements Response {
  constructor(
    public readonly status: number,
    public readonly body?: unknown,
    public readonly headers?: Record<string, string>,
  ) {}
}

export type Handler = (req: Request, deps: AppDeps) => Promise<unknown>;

interface Route {
  method: Method;
  pattern: RegExp;
  keys: string[];
  handler: Handler;
  status: number;
}

const CORRELATION_RE = /^[A-Za-z0-9._-]{8,64}$/;

export class Router {
  private readonly routes: Route[] = [];

  add(method: Method, path: string, handler: Handler, status = 200): this {
    const keys: string[] = [];
    const pattern = new RegExp(
      "^" +
        path.replace(/\//g, "\\/").replace(/\{(\w+)\}/g, (_, k: string) => {
          keys.push(k);
          return "([^/]+)";
        }) +
        "$",
    );
    this.routes.push({ method, pattern, keys, handler, status });
    return this;
  }

  match(method: string, path: string): { route: Route; params: Record<string, string> } | "method_not_allowed" | null {
    let pathMatched = false;
    for (const r of this.routes) {
      const m = r.pattern.exec(path);
      if (!m) continue;
      pathMatched = true;
      if (r.method !== method) continue;
      const params: Record<string, string> = {};
      r.keys.forEach((k, i) => (params[k] = decodeURIComponent(m[i + 1] ?? "")));
      return { route: r, params };
    }
    return pathMatched ? "method_not_allowed" : null;
  }
}

function lowerHeaders(h: Record<string, string | undefined> | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(h ?? {})) if (v !== undefined) out[k.toLowerCase()] = v;
  return out;
}

function errorBody(status: number, code: string, message: string, correlationId: string, details?: { field: string; issue: string }[]) {
  return { status, body: { error: { code, message, correlation_id: correlationId, ...(details ? { details } : {}) } } };
}

export async function dispatch(router: Router, event: APIGatewayProxyEventV2, deps: AppDeps): Promise<APIGatewayProxyStructuredResultV2> {
  const headers = lowerHeaders(event.headers);
  const incoming = headers["x-correlation-id"] ?? "";
  const correlationId = CORRELATION_RE.test(incoming) ? incoming : `req-${hex(32)}`;
  const origin = headers.origin;
  const cors: Record<string, string> =
    origin && deps.settings.allowedOrigins.includes(origin)
      ? {
          "Access-Control-Allow-Origin": origin,
          "Access-Control-Allow-Methods": "GET,POST,PUT,PATCH,DELETE",
          "Access-Control-Allow-Headers": "Authorization,Content-Type,X-Correlation-Id,X-CareShield-Demo-User",
          "Access-Control-Expose-Headers": "X-Correlation-Id",
          "Access-Control-Max-Age": "600",
          Vary: "Origin",
        }
      : {};
  const base = {
    "X-Correlation-Id": correlationId,
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    ...cors,
  };
  const method = event.requestContext.http.method.toUpperCase();
  if (method === "OPTIONS") return { statusCode: 204, headers: base };

  let result: Response;
  try {
    const m = router.match(method, event.rawPath);
    if (m === null) result = errorBody(404, "not_found", "Request could not be completed", correlationId);
    else if (m === "method_not_allowed") result = errorBody(405, "method_not_allowed", "Request could not be completed", correlationId);
    else {
      const rawBody = event.body ? Buffer.from(event.body, event.isBase64Encoded ? "base64" : "utf8") : null;
      const req: Request = {
        method: method as Method,
        path: event.rawPath,
        params: m.params,
        query: Object.fromEntries(new URLSearchParams(event.rawQueryString ?? "")),
        headers,
        body: rawBody ? rawBody.toString("utf8") : null,
        rawBody,
        correlationId,
        baseUrl: `${headers["x-forwarded-proto"] ?? "https"}://${headers.host ?? event.requestContext.domainName}`,
        claims: (event.requestContext as { authorizer?: { jwt?: { claims?: Record<string, unknown> } } }).authorizer?.jwt?.claims,
      };
      const out = await m.route.handler(req, deps);
      result = out instanceof Reply ? out : { status: m.route.status, body: out };
    }
  } catch (err) {
    if (err instanceof ApiError) result = errorBody(err.status, err.code, err.message, correlationId);
    else if (err instanceof ZodError) {
      const details = err.issues.map((i) => ({ field: i.path.join("."), issue: i.message }));
      result = errorBody(422, "validation_error", "Request validation failed", correlationId, details);
    } else {
      // Never leak internals; log with correlation ID only.
      console.error(JSON.stringify({ msg: "unhandled error", correlationId, error: (err as Error)?.name }));
      result = errorBody(500, "internal_error", "An unexpected error occurred", correlationId);
    }
  }
  return {
    statusCode: result.status,
    headers: { ...base, ...(result.body !== undefined ? { "Content-Type": "application/json" } : {}), ...result.headers },
    body: result.body === undefined ? "" : JSON.stringify(result.body),
  };
}

// --------------------------------------------------------------------------- helpers

export function parseBody<T extends ZodType>(req: Request, schema: T): z.infer<T> {
  let json: unknown;
  try {
    json = req.body ? JSON.parse(req.body) : {};
  } catch {
    throw new ApiError(400, "invalid_json", "Request body is not valid JSON");
  }
  return schema.parse(json);
}

export function parseQuery<T extends ZodType>(req: Request, schema: T): z.infer<T> {
  return schema.parse(req.query);
}

export const LimitCursor = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  cursor: z.string().max(64).optional(),
});

export type { Principal };
export { resolvePrincipal };
