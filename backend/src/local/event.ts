/** Build API Gateway HTTP API (v2) events — used by the local server and tests. */
import type { APIGatewayProxyEventV2 } from "aws-lambda";

export function apiEvent(method: string, url: string, opts: { headers?: Record<string, string>; body?: string | Buffer; host?: string } = {}): APIGatewayProxyEventV2 {
  const u = new URL(url, `http://${opts.host ?? "testserver"}`);
  const isBinary = Buffer.isBuffer(opts.body);
  return {
    version: "2.0",
    routeKey: "$default",
    rawPath: u.pathname,
    rawQueryString: u.search.replace(/^\?/, ""),
    headers: { host: u.host, "x-forwarded-proto": u.protocol.replace(":", ""), ...(opts.headers ?? {}) },
    requestContext: {
      accountId: "local",
      apiId: "local",
      domainName: u.host,
      domainPrefix: "local",
      http: { method: method.toUpperCase(), path: u.pathname, protocol: "HTTP/1.1", sourceIp: "127.0.0.1", userAgent: "local" },
      requestId: "local",
      routeKey: "$default",
      stage: "$default",
      time: new Date().toISOString(),
      timeEpoch: Date.now(),
    },
    body: opts.body === undefined ? undefined : isBinary ? (opts.body as Buffer).toString("base64") : (opts.body as string),
    isBase64Encoded: isBinary,
  } as APIGatewayProxyEventV2;
}
