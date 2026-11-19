import { describe, expect, it } from "vitest";
import { GetBucketEncryptionCommand, GetBucketPolicyStatusCommand, GetBucketVersioningCommand, GetPublicAccessBlockCommand, S3Client } from "@aws-sdk/client-s3";
import { mockClient } from "aws-sdk-client-mock";
import { LocalIntake, s3Posture, UnavailableCloudTrail, UnavailableGuardDuty, UnavailableMacie } from "../src/services/adapters";
import { TestClient } from "./helpers";

const SENSITIVE = ["CSMED-1", "CSMED-2", "1987", "Alex", "Example"];

function s3Mock(opts: { pabError?: string; encError?: string } = {}) {
  const m = mockClient(S3Client);
  const err = (name: string) => Object.assign(new Error(name), { name });
  if (opts.pabError) m.on(GetPublicAccessBlockCommand).rejects(err(opts.pabError));
  else m.on(GetPublicAccessBlockCommand).resolves({ PublicAccessBlockConfiguration: { BlockPublicAcls: true, IgnorePublicAcls: true, BlockPublicPolicy: true, RestrictPublicBuckets: true } });
  if (opts.encError) m.on(GetBucketEncryptionCommand).rejects(err(opts.encError));
  else m.on(GetBucketEncryptionCommand).resolves({ ServerSideEncryptionConfiguration: { Rules: [{ ApplyServerSideEncryptionByDefault: { SSEAlgorithm: "aws:kms", KMSMasterKeyID: "arn:key" } }] } });
  m.on(GetBucketVersioningCommand).resolves({ Status: "Enabled" });
  m.on(GetBucketPolicyStatusCommand).resolves({ PolicyStatus: { IsPublic: false } });
  return m;
}

describe("Evidence Theatre API", () => {
  it("serves a redacted preview aligned with demo annotations", async () => {
    const c = new TestClient();
    const r = await c.get("/api/documents/spc-referral-letter/preview", "u-analyst");
    expect(r.json.available).toBe(true);
    for (const t of SENSITIVE) expect(r.text).not.toContain(t);
    const anns = (await c.get("/api/documents/spc-referral-letter/annotations", "u-analyst")).json;
    const rows = new Set(r.json.lines.filter((l: any) => l.kind === "label").map((l: any) => l.y.toFixed(3)));
    for (const a of anns) {
      expect(a.basis).toBe("demo_fixture_coordinates");
      expect(rows.has(a.y.toFixed(3))).toBe(true);
      expect(a.masked_preview).toContain("•");
    }
  });

  it("falls back to page-level findings without a validated rendering", async () => {
    const c = new TestClient();
    const p = (await c.get("/api/documents/spc-patient-record/preview", "u-analyst")).json;
    expect(p.available).toBe(false);
    expect(p.note).toContain("page level");
    const anns = (await c.get("/api/documents/spc-patient-record/annotations", "u-analyst")).json;
    expect(anns.map((a: any) => a.basis)).toEqual(["macie_page_level"]);
  });

  it("denies the redacted preview to clinicians", async () => {
    expect((await new TestClient().get("/api/documents/spc-referral-letter/preview", "u-specialist")).status).toBe(403);
  });

  it("never infers public exposure in the access lens", async () => {
    const a = (await new TestClient().get("/api/investigations/CS-2026-0142/access", "u-analyst")).json;
    expect([a.public_access, a.iam.status]).toEqual(["not_evaluated", "not_evaluated"]);
    expect(a.grants.map((g: any) => g.id)).toEqual(["grant-142-specialist"]);
    expect(a.decisions[0].decision).toBe("allow");
  });

  it("reports encryption checks as not evaluated without AWS", async () => {
    const e = (await new TestClient().get("/api/investigations/CS-2026-0142/encryption", "u-analyst")).json;
    expect(e.verified).toBe(false);
    expect(new Set(e.bucket_checks.map((c: any) => c.status))).toEqual(new Set(["not_evaluated"]));
    expect(e.object_encryption.kms_key_ref).toBe("alias/careshield-demo-data");
  });

  it("includes the consent disclaimer", async () => {
    const c = (await new TestClient().get("/api/investigations/CS-2026-0142/consent", "u-analyst")).json;
    expect(c.consents[0].subject_ref).toBe("SYN-PATIENT-0142");
    expect(c.note).toContain("does not imply");
  });

  it("scopes the case graph to the case", async () => {
    const g = (await new TestClient().get("/api/investigations/CS-2026-0142/graph", "u-analyst")).json;
    const ids = new Set(g.nodes.map((n: any) => n.id));
    expect(ids.has("CS-2026-0142") && !ids.has("CS-2026-0138") && !ids.has("fnd-macie-0138")).toBe(true);
  });

  it("records notes with an event and audit entry, and rejects empty notes", async () => {
    const c = new TestClient();
    expect((await c.post("/api/investigations/CS-2026-0142/notes", "u-analyst", { note: "Checked prefix" })).status).toBe(201);
    expect(c.store.events.all().some((e) => e.type === "review.note_added" && e.case_id === "CS-2026-0142" && e.provenance === "application")).toBe(true);
    expect(c.store.audit.all().at(-1)!.action).toBe("case:note");
    expect((await c.post("/api/investigations/CS-2026-0142/notes", "u-analyst", { note: "" })).status).toBe(422);
  });

  it("enforces the status state machine and admin-only closure", async () => {
    const c = new TestClient();
    const url = "/api/investigations/CS-2026-0142/status";
    expect((await c.patch(url, "u-analyst", { state: "contained", reason: "Access verified" })).status).toBe(200);
    expect((await c.patch(url, "u-analyst", { state: "open", reason: "nope" })).status).toBe(409);
    expect((await c.patch(url, "u-analyst", { state: "closed", reason: "done" })).status).toBe(403);
    expect((await c.patch(url, "u-secadmin", { state: "closed", reason: "done" })).status).toBe(200);
    const reviews = (await c.get("/api/investigations/CS-2026-0142/reviews", "u-analyst")).json;
    expect(reviews.at(-1).note.startsWith("Status contained → closed")).toBe(true);
  });

  it("posture checks: pass, fail, and not-evaluated (never passed when unreadable)", async () => {
    const ok = s3Mock();
    expect(new Set((await s3Posture(new S3Client({ region: "ap-southeast-2" }), "b")).map((c) => c.status))).toEqual(new Set(["passed"]));
    ok.restore();
    const bad = s3Mock({ pabError: "AccessDenied", encError: "ServerSideEncryptionConfigurationNotFoundError" });
    const checks = Object.fromEntries((await s3Posture(new S3Client({ region: "ap-southeast-2" }), "b")).map((c) => [c.key, c.status]));
    expect(checks.s3_public_access_block).toBe("not_evaluated");
    expect(checks.s3_default_encryption).toBe("failed");
    bad.restore();
  });

  it("feeds live posture into the access lens", async () => {
    const m = s3Mock();
    class LiveStorage extends LocalIntake {
      override posture(bucket: string) {
        return s3Posture(new S3Client({ region: "ap-southeast-2" }), bucket);
      }
    }
    const c = new TestClient({ adapters: { storage: new LiveStorage(true), macie: new UnavailableMacie(), guardduty: new UnavailableGuardDuty(), cloudtrail: new UnavailableCloudTrail() } });
    const a = (await c.get("/api/investigations/CS-2026-0142/access", "u-analyst")).json;
    expect([a.public_access, a.iam.status]).toEqual(["not_public_verified", "verified"]);
    m.restore();
  });
});
