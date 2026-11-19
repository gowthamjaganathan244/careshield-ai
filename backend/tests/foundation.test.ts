import { describe, expect, it } from "vitest";
import { ConfigError } from "../src/utils/config";
import { settings, TestClient } from "./helpers";

describe("API foundation", () => {
  it("health is public", async () => {
    expect((await new TestClient().get("/api/health")).json).toEqual({ status: "ok" });
  });

  it("denies unauthenticated requests with a safe envelope", async () => {
    const r = await new TestClient().get("/api/documents");
    expect(r.status).toBe(401);
    expect(r.json.error.code).toBe("unauthenticated");
    expect(r.json.error.correlation_id).toBe(r.headers["X-Correlation-Id"]);
  });

  it("denies unknown demo identities", async () => {
    expect((await new TestClient().get("/api/me", "u-nobody")).status).toBe(401);
  });

  it("refuses demo auth outside synthetic mode", () => {
    expect(() => settings({ dataMode: "aws", intakeBucket: "b", tableName: "t", auditTableName: "a" })).toThrow(ConfigError);
  });

  it("propagates valid correlation IDs and replaces malformed ones", async () => {
    const c = new TestClient();
    expect((await c.get("/api/me", "u-analyst", { "x-correlation-id": "test-corr-12345" })).headers["X-Correlation-Id"]).toBe("test-corr-12345");
    expect((await c.get("/api/me", "u-analyst", { "x-correlation-id": "<script>" })).headers["X-Correlation-Id"]).toMatch(/^req-/);
  });

  it("sets security headers and CORS only for allowed origins", async () => {
    const c = new TestClient();
    const ok = await c.get("/api/health", undefined, { origin: "http://localhost:3000" });
    expect(ok.headers["Access-Control-Allow-Origin"]).toBe("http://localhost:3000");
    expect(ok.headers["X-Content-Type-Options"]).toBe("nosniff");
    expect((await c.get("/api/health", undefined, { origin: "https://evil.example" })).headers["Access-Control-Allow-Origin"]).toBeUndefined();
  });

  it("never claims AWS integrations are connected in synthetic mode", async () => {
    const env = (await new TestClient().get("/api/environment", "u-analyst")).json;
    expect(env.synthetic).toBe(true);
    expect(env.region).toBe("ap-southeast-2");
    expect(new Set(env.integrations.map((i: { status: string }) => i.status))).toEqual(new Set(["synthetic_fixture"]));
  });

  it("analyst lists all org documents with finding summaries", async () => {
    const page = (await new TestClient().get("/api/documents", "u-analyst")).json;
    expect(page.total).toBe(5);
    const referral = page.items.find((i: any) => i.specimen.id === "spc-referral-letter");
    expect(referral.finding_count).toBe(1);
    expect(referral.highest_severity).toBe("high");
    expect(page.items.every((i: any) => i.specimen.provenance === "synthetic_fixture")).toBe(true);
  });

  it("specialist only sees granted documents without finding details", async () => {
    const page = (await new TestClient().get("/api/documents", "u-specialist")).json;
    expect(page.items.map((i: any) => i.specimen.id)).toEqual(["spc-referral-letter"]);
    expect(page.items[0].finding_count).toBeNull();
  });

  it("specialist cannot read findings", async () => {
    expect((await new TestClient().get("/api/documents/spc-referral-letter/findings", "u-specialist")).status).toBe(403);
  });

  it("wrong organisation gets 404 and the denial is audited", async () => {
    const c = new TestClient();
    expect((await c.get("/api/investigations/CS-2026-0142", "u-outsider")).status).toBe(404);
    const denied = c.store.audit.all().filter((a) => a.result === "denied");
    expect(denied.at(-1)?.actor).toBe("u-outsider");
  });

  it("outsider lists no documents", async () => {
    expect((await new TestClient().get("/api/documents", "u-outsider")).json.total).toBe(0);
  });

  it("paginates with opaque cursors", async () => {
    const c = new TestClient();
    const first = (await c.get("/api/documents?limit=2", "u-analyst")).json;
    expect(first.items).toHaveLength(2);
    const second = (await c.get(`/api/documents?limit=2&cursor=${first.next_cursor}`, "u-analyst")).json;
    const a = new Set(first.items.map((i: any) => i.specimen.id));
    expect(second.items.some((i: any) => a.has(i.specimen.id))).toBe(false);
  });

  it("rejects invalid cursors and out-of-range limits", async () => {
    const c = new TestClient();
    const bad = await c.get("/api/documents?cursor=!!!", "u-analyst");
    expect(bad.status).toBe(400);
    expect(bad.json.error.code).toBe("invalid_cursor");
    const big = await c.get("/api/documents?limit=1000", "u-analyst");
    expect(big.status).toBe(422);
    expect(big.json.error.code).toBe("validation_error");
  });

  it("opens a case and orders its timeline by source time", async () => {
    const c = new TestClient();
    const kase = (await c.get("/api/investigations/CS-2026-0142", "u-analyst")).json;
    expect(kase.specimen.filename).toBe("Referral_Letter.pdf");
    expect(kase.findings.map((f: any) => f.id)).toEqual(["fnd-macie-0142"]);
    const tl = (await c.get("/api/investigations/CS-2026-0142/timeline", "u-analyst")).json;
    const times = tl.events.map((e: any) => e.occurred_at);
    expect(times).toEqual([...times].sort());
    expect(tl.ordering).toBe("source_occurred_at");
  });

  it("clinicians cannot open security cases", async () => {
    expect((await new TestClient().get("/api/investigations/CS-2026-0142", "u-gp")).status).toBe(403);
  });

  it("unknown routes return a safe 404", async () => {
    const r = await new TestClient().get("/api/does-not-exist");
    expect(r.status).toBe(404);
    expect(r.text).not.toContain("stack");
  });

  it("case list includes owner and specimen names", async () => {
    const items = (await new TestClient().get("/api/investigations", "u-analyst")).json.items;
    const f = items.find((i: any) => i.investigation.id === "CS-2026-0142");
    expect(f.owner_name).toMatch(/^Jordan Hale/);
    expect(f.specimen_filename).toBe("Referral_Letter.pdf");
  });

  it("overview graph is grounded in stored records", async () => {
    const c = new TestClient();
    const g = (await c.get("/api/graph/overview", "u-analyst")).json;
    const ids = new Set(g.nodes.map((n: any) => n.id));
    expect(g.edges.every((e: any) => ids.has(e.source) && ids.has(e.target))).toBe(true);
    expect(new Set(g.edges.map((e: any) => e.basis))).toEqual(new Set(["recorded"]));
    for (const id of ["spc-referral-letter", "fnd-macie-0142", "CS-2026-0142", "grant-142-specialist"]) expect(ids.has(id)).toBe(true);
    const findingIds = new Set(c.store.findings.all().map((f) => f.id));
    expect(g.nodes.filter((n: any) => n.kind.endsWith("_finding")).every((n: any) => findingIds.has(n.id))).toBe(true);
  });

  it("graph requires a security role", async () => {
    expect((await new TestClient().get("/api/graph/overview", "u-specialist")).status).toBe(403);
  });

  it("recent events are newest first", async () => {
    const items = (await new TestClient().get("/api/events?limit=5", "u-analyst")).json.items;
    expect(items).toHaveLength(5);
    expect(items[0].occurred_at >= items[1].occurred_at).toBe(true);
  });
});
