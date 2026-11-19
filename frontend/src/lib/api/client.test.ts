import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { ApiError, apiRequest } from "./client";

function mockFetch(status: number, body: unknown) {
  return vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify(body), { status }));
}

describe("apiRequest", () => {
  afterEach(() => vi.restoreAllMocks());

  it("validates successful responses with the schema", async () => {
    mockFetch(200, { status: "ok" });
    await expect(apiRequest("/api/health", z.object({ status: z.literal("ok") }))).resolves.toEqual({ status: "ok" });
  });

  it("rejects unexpected response shapes", async () => {
    mockFetch(200, { unexpected: true });
    await expect(apiRequest("/x", z.object({ status: z.string() }))).rejects.toMatchObject({ code: "invalid_response" });
  });

  it("surfaces the API error envelope with correlation id", async () => {
    mockFetch(403, { error: { code: "forbidden", message: "Nope", correlation_id: "req-abc" } });
    const err = await apiRequest("/x", z.unknown()).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 403, code: "forbidden", correlationId: "req-abc" });
  });

  it("maps network failures to a safe unavailable state", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("Failed to fetch"));
    await expect(apiRequest("/x", z.unknown())).rejects.toMatchObject({ code: "network_unavailable" });
  });

  it("sends a correlation id and demo identity header", async () => {
    const spy = mockFetch(200, {});
    await apiRequest("/x", z.unknown());
    const headers = spy.mock.calls[0]![1]!.headers as Record<string, string>;
    expect(headers["X-Correlation-Id"]).toMatch(/^web-/);
    expect(headers["X-CareShield-Demo-User"]).toBe("u-analyst");
  });
});
