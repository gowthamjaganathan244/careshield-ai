import { describe, expect, it } from "vitest";
import { InMemoryStore } from "../src/data/store";
import { processEvent } from "../src/handlers/ingest";
import { gdSeverity, InvalidFinding, normaliseGuardDuty, normaliseSecurityHub } from "../src/events/normalise";
import { TestClient } from "./helpers";
import { gdRaw, shRaw } from "./raw";

describe("threat normalisers", () => {
  it.each([[2, "low"], [5.5, "medium"], [8, "high"], [9.5, "critical"]])("GuardDuty severity %d → %s", (score, sev) => {
    expect(gdSeverity(score)).toBe(sev);
  });

  it("labels GuardDuty samples", () => {
    const f = normaliseGuardDuty(gdRaw(), "org-riverside", "live_aws");
    expect([f.provenance, f.title.startsWith("[SAMPLE]"), f.resource.type, f.resource.identifier]).toEqual(["aws_sample", true, "AWS::S3::Bucket", "cs-intake"]);
    const real = normaliseGuardDuty(gdRaw({ sample: false }), "org-riverside", "live_aws");
    expect([real.provenance, real.title.startsWith("[SAMPLE]")]).toEqual(["live_aws", false]);
  });

  it("dedupes Security Hub copies of GuardDuty findings", async () => {
    const s = InMemoryStore.seeded();
    const arn = "arn:aws:guardduty:ap-southeast-2:111122223333:detector/abc/finding/dup1";
    const cases = s.investigations.all().length;
    expect((await processEvent({ id: "e1", source: "aws.guardduty", "detail-type": "GuardDuty Finding", detail: gdRaw({ fid: "dup1" }) }, s, "org-riverside")).status).toBe("created");
    const sh = await processEvent({ id: "e2", source: "aws.securityhub", "detail-type": "Security Hub Findings - Imported", detail: { findings: [shRaw(arn, "GuardDuty")] } }, s, "org-riverside");
    expect(sh.status.startsWith("duplicate")).toBe(true);
    expect(s.investigations.all().length).toBe(cases + 1);
  });

  it("keeps native Security Hub identifiers", () => {
    const arn = "arn:aws:securityhub:ap-southeast-2:111122223333:subscription/aws-foundational/v/1.0.0/S3.5/finding/x1";
    const f = normaliseSecurityHub(shRaw(arn), "org-riverside", "live_aws");
    expect([f.provider, f.provider_finding_id, f.workflow_status]).toEqual(["security_hub", arn, "notified"]);
  });

  it("rejects malformed Security Hub findings", () => {
    expect(() => normaliseSecurityHub({ Id: "x" }, "org-riverside", "live_aws")).toThrow(InvalidFinding);
  });
});

describe("Threat Intelligence API", () => {
  it("filters, searches and sorts the queue", async () => {
    const c = new TestClient();
    const q = (await c.get("/api/threats/findings", "u-analyst")).json.items;
    expect(new Set(q.map((f: any) => f.provider))).toEqual(new Set(["guardduty", "security_hub"]));
    expect((await c.get("/api/threats/findings?q=S3.5", "u-analyst")).json.items.map((f: any) => f.id)).toEqual(["fnd-sh-0146"]);
    expect((await c.get("/api/threats/findings?sort=severity", "u-analyst")).json.items[0].provider_severity).toBe("medium");
    expect((await c.get("/api/threats/findings?provider=guardduty", "u-analyst")).json.total).toBe(1);
  });

  it("denies clinicians", async () => {
    expect((await new TestClient().get("/api/threats/findings", "u-gp")).status).toBe(403);
  });

  it("returns details and a recorded-only attack path", async () => {
    const c = new TestClient();
    expect((await c.get("/api/threats/findings/fnd-gd-0145", "u-analyst")).json.related_findings.map((f: any) => f.id)).toEqual(["fnd-sh-0146"]);
    const g = (await c.get("/api/threats/findings/fnd-gd-0145/graph", "u-analyst")).json;
    const ids = new Set(g.nodes.map((n: any) => n.id));
    expect(["fnd-gd-0145", "fnd-sh-0146", "CS-2026-0145"].every((id) => ids.has(id))).toBe(true);
    expect(g.edges.every((e: any) => e.basis === "recorded")).toBe(true);
    expect(g.notes.some((n: string) => n.includes("No CareShield specimens"))).toBe(true);
  });

  it("marks inferred edges when specimens share the affected bucket", async () => {
    const c = new TestClient();
    const f = (await c.store.findings.get("fnd-gd-0145"))!;
    await c.store.findings.put({ ...f, resource: { ...f.resource, identifier: "careshield-demo-intake-synthetic" } });
    const g = (await c.get("/api/threats/findings/fnd-gd-0145/graph", "u-analyst")).json;
    const inferred = g.edges.filter((e: any) => e.basis === "inferred");
    expect(inferred.length > 0 && inferred.every((e: any) => e.meaning.includes("unverified"))).toBe(true);
  });

  it("updates local triage without touching provider severity, and audits", async () => {
    const c = new TestClient();
    const r = await c.patch("/api/threats/findings/fnd-gd-0145/triage", "u-analyst", { workflow_status: "notified" });
    expect([r.status, r.json.provider_severity]).toEqual([200, "low"]);
    expect(c.store.audit.all().at(-1)!.action).toBe("finding:triage");
  });

  it("restricts sample generation to admins and requires AWS", async () => {
    const c = new TestClient();
    expect((await c.post("/api/threats/samples", "u-analyst")).status).toBe(403);
    const r = await c.post("/api/threats/samples", "u-secadmin");
    expect([r.status, r.json.error.code]).toEqual([503, "setup_required"]);
  });

  it("never reports posture as passed without evidence", async () => {
    const p = (await new TestClient().get("/api/posture", "u-analyst")).json;
    expect(new Set(p.checks.map((c: any) => c.status))).toEqual(new Set(["not_evaluated"]));
    expect(p.score).toBeUndefined();
  });
});
