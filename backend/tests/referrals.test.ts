import { describe, expect, it } from "vitest";
import { accessConsent, patient, serviceRequest, validateFhir } from "../src/referrals/fhir";
import { fixtureReferral } from "../src/referrals/seed";
import { TestClient } from "./helpers";

describe("FHIR R4 validation (official HL7 JSON Schema subset)", () => {
  it("accepts every fixture resource", () => {
    const r = fixtureReferral() as any;
    const all = [r.resources.organization, r.resources.requester, r.resources.performer, r.resources.patient, r.resources.service_request, r.resources.document_reference, ...r.resources.consents];
    for (const res of all) expect(validateFhir(res), `${res.resourceType}: ${validateFhir(res).errors.join("; ")}`).toMatchObject({ valid: true });
  });

  it("rejects invalid formats, types and unknown properties", () => {
    const sr = serviceRequest({ id: "sr-x", patientId: "p", requesterId: "a", performerId: "b", authoredOn: "2026-11-19T00:00:00Z", reason: "r" });
    expect(validateFhir({ ...sr, authoredOn: "yesterday" }).valid).toBe(false);
    expect(validateFhir({ ...sr, status: " bad code" }).valid).toBe(false);
    expect(validateFhir({ ...patient("SYN-1"), active: "yes" }).valid).toBe(false);
    expect(validateFhir({ ...patient("SYN-1"), favouriteColour: "blue" }).valid).toBe(false);
  });

  it("tags synthetic resources HTEST and models the application policy, not legal consent", () => {
    const c = accessConsent({ id: "c1", patientId: "p", granteeId: "g", documentId: "d", start: "2026-11-19T00:00:00Z", end: "2026-12-19T00:00:00Z", active: false, dateTime: "2026-11-19T00:00:00Z" });
    expect((c.meta as any).security[0].code).toBe("HTEST");
    expect(c.status).toBe("inactive");
    expect((c.provision as any).type).toBe("deny");
    expect((c.policyRule as any).text).toMatch(/Not a legal consent determination/);
  });
});

describe("Consent & Secure Referral workflow", () => {
  it("runs create → grant → allow → withdraw → deny with persisted, ordered events", async () => {
    const c = new TestClient();
    const created = await c.post("/api/referrals", "u-gp", { specialist_id: "u-specialist", reason: "Specialist review (synthetic)" });
    expect(created.status, created.text).toBe(201);
    const ref = created.json.referral;
    expect(created.json.validation.every((v: any) => v.valid)).toBe(true);
    expect(ref.resources.patient.id).toMatch(/^SYN-PATIENT-/);

    // No grant yet → denied.
    expect((await c.post(`/api/referrals/${ref.id}/access`, "u-specialist")).status).toBe(403);

    const grant = (await c.post(`/api/referrals/${ref.id}/grants`, "u-gp", { grantee_id: "u-specialist", purpose: "Specialist review", valid_days: 7 })).json;
    expect(grant.validation.valid).toBe(true);
    const allowed = await c.post(`/api/referrals/${ref.id}/access`, "u-specialist");
    expect([allowed.status, allowed.json.decision.decision, allowed.json.document.delivery]).toEqual([200, "allow", "application_mediated"]);

    const w = await c.post(`/api/referrals/${ref.id}/grants/${grant.grant.id}/withdraw`, "u-gp", { reason: "Episode of care complete" });
    expect(w.json.status).toBe("withdrawn");

    // The very next request is evaluated against current state and denied.
    const denied = await c.post(`/api/referrals/${ref.id}/access`, "u-specialist");
    expect([denied.status, denied.json.error.code]).toEqual([403, "access_denied"]);

    const types = (await c.get(`/api/investigations/${ref.case_id}/timeline`, "u-analyst")).json.events.map((e: any) => e.type);
    expect(types.filter((t: string) => t.startsWith("access.") || t === "referral.created")).toEqual([
      "referral.created", "access.denied", "access.granted", "access.evaluated", "access.withdrawn", "access.denied",
    ]);
    const decisions = c.store.decisions.all().filter((d) => d.principal_id === "u-specialist" && d.resource_id === ref.specimen_id).map((d) => d.decision);
    expect(decisions).toEqual(["deny", "allow", "deny"]);
    expect(c.store.audit.all().filter((a) => a.action === "document:view" && a.actor === "u-specialist").map((a) => a.result)).toEqual(["denied", "success", "denied"]);
    const detail = (await c.get(`/api/referrals/${ref.id}`, "u-gp")).json;
    expect(detail.referral.resources.consents[0].status).toBe("inactive");
    expect(detail.limitations.join(" ")).toMatch(/presigned/i);
  });

  it("applies the flagship fixture scenario on ref-142 and case CS-2026-0142", async () => {
    const c = new TestClient();
    expect((await c.post("/api/referrals/ref-142/access", "u-specialist")).status).toBe(200);
    expect((await c.post("/api/referrals/ref-142/grants/grant-142-specialist/withdraw", "u-gp", { reason: "Demo withdrawal" })).status).toBe(200);
    expect((await c.post("/api/referrals/ref-142/access", "u-specialist")).status).toBe(403);
    const tl = (await c.get("/api/investigations/CS-2026-0142/timeline", "u-analyst")).json.events.map((e: any) => e.type);
    expect(tl.slice(-3)).toEqual(["access.evaluated", "access.withdrawn", "access.denied"]);
  });

  it("enforces who may create, grant and withdraw", async () => {
    const c = new TestClient();
    expect((await c.post("/api/referrals", "u-specialist", { specialist_id: "u-specialist", reason: "x y z" })).status).toBe(403);
    expect((await c.post("/api/referrals", "u-gp", { specialist_id: "u-analyst", reason: "x y z" })).status).toBe(422);
    expect((await c.post("/api/referrals/ref-142/grants", "u-specialist", { grantee_id: "u-specialist", purpose: "self" })).status).toBe(403);
    expect((await c.post("/api/referrals/ref-142/grants/grant-142-specialist/withdraw", "u-analyst", { reason: "not mine" })).status).toBe(403);
    expect((await c.post("/api/referrals/ref-142/access", "u-outsider")).status).toBe(404);
    expect((await c.get("/api/referrals/ref-142", "u-outsider")).status).toBe(404);
  });

  it("scopes referral listings", async () => {
    const c = new TestClient();
    expect((await c.get("/api/referrals", "u-specialist")).json.map((r: any) => r.id)).toEqual(["ref-142"]);
    expect((await c.get("/api/referrals", "u-analyst")).json.length).toBe(1);
  });
});

describe("Audit, compliance mapping and reports", () => {
  it("filters the audit trail and documents its protection model", async () => {
    const c = new TestClient();
    await c.get("/api/investigations/CS-2026-0142", "u-outsider"); // produces a denial
    const r = (await c.get("/api/audit?result=denied", "u-analyst")).json;
    expect(r.items.every((e: any) => e.result === "denied")).toBe(true);
    expect(r.protection).toMatch(/Not an immutable ledger/);
    expect((await c.get("/api/audit", "u-specialist")).status).toBe(403);
  });

  it("maps APPs with evidence, coverage and limitations — never claiming compliance", async () => {
    const m = (await new TestClient().get("/api/compliance/app-mapping", "u-analyst")).json;
    expect(m.principles.map((p: any) => p.principle.slice(0, 6))).toEqual(["APP 6 ", "APP 11", "APP 12"]);
    expect(m.disclaimer).toMatch(/not a statement of APP compliance/i);
    expect(m.principles.every((p: any) => p.limitations.length > 0 && p.evidence.length > 0)).toBe(true);
  });

  it("generates a deterministic redacted report", async () => {
    const c = new TestClient();
    const r = (await c.post("/api/reports/CS-2026-0142", "u-analyst")).json;
    expect(r.report.case.id).toBe("CS-2026-0142");
    expect(r.markdown).toContain("Synthetic demonstration data");
    expect(r.markdown).not.toMatch(/CSMED-\d{6}|Alex|1987/);
    expect(r.report.ai_summary).toBeNull();
    expect((await c.post("/api/reports/CS-2026-0142", "u-gp")).status).toBe(403);
  });
});
