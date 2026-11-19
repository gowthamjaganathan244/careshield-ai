import { describe, expect, it } from "vitest";
import { InMemoryStore } from "../src/data/store";
import { ingestFinding } from "../src/events/ingest";
import { InvalidFinding, normaliseMacie } from "../src/events/normalise";
import { LocalIntake, S3Storage, UnavailableCloudTrail, UnavailableGuardDuty, type Macie, type MacieJobStatus } from "../src/services/adapters";
import { settings, TestClient } from "./helpers";
import { macieRaw } from "./raw";
import { makeZip } from "./zip";

const PDF = Buffer.concat([Buffer.from("%PDF-1.7\n% SYNTHETIC DOCUMENT - NOT A REAL PATIENT\n"), Buffer.alloc(200, "x")]);
const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

async function upload(c: TestClient, user: string, filename: string, contentType: string, body: Buffer) {
  const auth = await c.post("/api/documents/upload-requests", user, { filename, content_type: contentType, size_bytes: body.length });
  expect(auth.status, auth.text).toBe(201);
  expect([auth.json.mode, auth.json.method]).toEqual(["local_intake", "PUT"]);
  const put = await c.request("PUT", new URL(auth.json.url).pathname, { user, body, headers: { "content-type": contentType } });
  expect(put.status, put.text).toBe(204);
  return c.post("/api/documents/confirm", user, { upload_id: auth.json.upload_id });
}

describe("secure upload", () => {
  it("runs the full local upload flow and records event + audit", async () => {
    const c = new TestClient();
    const r = await upload(c, "u-gp", "Referral_Synthetic.pdf", "application/pdf", PDF);
    expect(r.status).toBe(201);
    const s = r.json;
    expect(s.classification_status).toBe("not_scanned");
    expect([s.bucket, s.provenance, s.encryption.verified]).toEqual(["local-intake (not S3)", "application", false]);
    expect(s.object_key.startsWith(`intake/org-riverside/${s.id}/`)).toBe(true);
    expect(c.store.events.all().some((e) => e.type === "document.uploaded" && e.resource === s.id)).toBe(true);
    expect(c.store.audit.all().some((a) => a.action === "document:upload" && a.result === "success")).toBe(true);
  });

  it.each([
    ["scan.png", "image/png", 415, "unsupported_type"],
    ["notes.pdf", "text/plain", 415, "content_type_mismatch"],
    ["../../etc/passwd.txt", "text/plain", 422, "invalid_filename"],
    ["script.exe", "application/octet-stream", 415, "unsupported_type"],
  ])("rejects declared metadata %s", async (filename, content_type, status, code) => {
    const r = await new TestClient().post("/api/documents/upload-requests", "u-gp", { filename, content_type, size_bytes: 100 });
    expect([r.status, r.json.error.code]).toEqual([status, code]);
  });

  it("rejects oversize files", async () => {
    const r = await new TestClient().post("/api/documents/upload-requests", "u-gp", { filename: "big.pdf", content_type: "application/pdf", size_bytes: 50 * 1024 * 1024 });
    expect(r.status).toBe(413);
  });

  it("rejects disguised files on confirmation and audits it", async () => {
    const c = new TestClient();
    const r = await upload(c, "u-gp", "fake.pdf", "application/pdf", Buffer.from("MZ\x90\x00 not really a pdf".repeat(5)));
    expect([r.status, r.json.error.code]).toEqual([422, "content_mismatch"]);
    expect(c.store.audit.all().some((a) => a.action === "document:upload_rejected")).toBe(true);
  });

  it("rejects invalid JSON content", async () => {
    expect((await upload(new TestClient(), "u-gp", "data.json", "application/json", Buffer.from('{"synthetic": tru'))).status).toBe(422);
  });

  it("requires DOCX files to contain a Word document", async () => {
    const c = new TestClient();
    expect((await upload(c, "u-gp", "letter.docx", DOCX, makeZip({ "word/document.xml": "<w:document>SYNTHETIC</w:document>" }))).status).toBe(201);
    expect((await upload(c, "u-gp", "fake.docx", DOCX, makeZip({ "other.txt": "zip but not docx" }))).status).toBe(422);
  });

  it("rejects size mismatches and incomplete uploads", async () => {
    const c = new TestClient();
    const a = (await c.post("/api/documents/upload-requests", "u-gp", { filename: "a.pdf", content_type: "application/pdf", size_bytes: 10 })).json;
    const put = await c.request("PUT", new URL(a.url).pathname, { user: "u-gp", body: PDF, headers: { "content-type": "application/pdf" } });
    expect([put.status, put.json.error.code]).toEqual([422, "size_mismatch"]);
    expect((await c.post("/api/documents/confirm", "u-gp", { upload_id: a.upload_id })).status).toBe(409);
  });

  it("binds the upload authorisation to the requesting user", async () => {
    const c = new TestClient();
    const a = (await c.post("/api/documents/upload-requests", "u-gp", { filename: "a.pdf", content_type: "application/pdf", size_bytes: PDF.length })).json;
    expect((await c.post("/api/documents/confirm", "u-clinicadmin", { upload_id: a.upload_id })).status).toBe(404);
  });

  it("denies uploads to specialists and analysts", async () => {
    const c = new TestClient();
    const body = { filename: "a.pdf", content_type: "application/pdf", size_bytes: 10 };
    expect((await c.post("/api/documents/upload-requests", "u-specialist", body)).status).toBe(403);
    expect((await c.post("/api/documents/upload-requests", "u-analyst", body)).status).toBe(403);
  });

  it("scopes the S3 presigned POST policy tightly (SigV4)", async () => {
    process.env.AWS_ACCESS_KEY_ID = "AKIDEXAMPLE"; // dummy: presigning is local, no AWS call is made
    process.env.AWS_SECRET_ACCESS_KEY = "dummy-not-a-secret";
    const s = settings({ dataMode: "aws", authMode: "cognito", intakeBucket: "cs-intake", tableName: "t", auditTableName: "a", kmsKeyArn: "arn:aws:kms:ap-southeast-2:111122223333:key/abc" });
    const t = await new S3Storage(s).uploadTarget("intake/org/spc-1/a.pdf", "application/pdf", 1234);
    const policy = JSON.stringify(JSON.parse(Buffer.from(t.fields.Policy ?? t.fields.policy!, "base64").toString()).conditions);
    expect(policy).toContain('["eq","$key","intake/org/spc-1/a.pdf"]');
    expect(policy).toContain('["content-length-range",1,1234]');
    expect(policy).toContain('{"x-amz-server-side-encryption":"aws:kms"}');
    expect(policy).toContain("arn:aws:kms:ap-southeast-2:111122223333:key/abc");
    expect(t.fields["X-Amz-Algorithm"]).toBe("AWS4-HMAC-SHA256");
    expect(t.fields["X-Amz-Credential"]).toContain("AKIDEXAMPLE");
    expect(t.url).toContain("cs-intake");
  });
});

describe("Macie classification", () => {
  it("reports setup-required in synthetic mode", async () => {
    const r = await new TestClient().post("/api/classification-jobs", "u-analyst", { specimen_ids: ["spc-consent-form"] });
    expect([r.status, r.json.error.code]).toEqual([503, "setup_required"]);
  });

  it("refuses to classify images and denies clinicians", async () => {
    const c = new TestClient();
    expect((await c.post("/api/classification-jobs", "u-analyst", { specimen_ids: ["spc-scanned-image"] })).status).toBe(422);
    expect((await c.post("/api/classification-jobs", "u-gp", { specimen_ids: ["spc-consent-form"] })).status).toBe(403);
  });

  it("normalises severity, page locations and custom identifiers", () => {
    const f = normaliseMacie(macieRaw(), "org-riverside", "live_aws");
    expect([f.provider_severity, f.triage_priority, f.specimen_id, f.provenance]).toEqual(["medium", "untriaged", "spc-consent-form", "live_aws"]);
    expect(f.detections.map((d) => d.type)).toEqual(["NAME", "CUSTOM:CSMED_IDENTIFIER"]);
    expect(f.detections[0]!.occurrences[0]!.page_number).toBe(1);
  });

  it("labels sample findings and rejects malformed ones", () => {
    expect(normaliseMacie(macieRaw({ sample: true }), "org-riverside", "live_aws").provenance).toBe("aws_sample");
    const bad: Record<string, unknown> = macieRaw();
    delete bad.resourcesAffected;
    expect(() => normaliseMacie(bad, "org-riverside", "live_aws")).toThrow(InvalidFinding);
  });

  it("ingests idempotently without duplicate cases", async () => {
    const s = InMemoryStore.seeded();
    const r1 = await ingestFinding(s, normaliseMacie(macieRaw(), "org-riverside", "live_aws"));
    const before = s.investigations.all().length;
    const r2 = await ingestFinding(s, normaliseMacie(macieRaw(), "org-riverside", "live_aws"));
    const r3 = await ingestFinding(s, normaliseMacie(macieRaw({ updated: "2026-11-19T05:00:00Z" }), "org-riverside", "live_aws"));
    expect([r1.outcome, r2.outcome, r3.outcome]).toEqual(["created", "duplicate_ignored", "duplicate_updated"]);
    expect(s.investigations.all().length).toBe(before);
    expect(r1.case_id).toBe(r2.case_id);
    expect((await s.specimens.get("spc-consent-form"))!.classification_status).toBe("classified");
    const ev = s.events.all().filter((e) => e.resource === r1.finding_id);
    expect(ev).toHaveLength(1);
    expect(ev[0]!.ingested_at! >= ev[0]!.occurred_at).toBe(true);
  });

  class FakeMacie implements Macie {
    readonly live = true;
    status = "RUNNING";
    created: { bucket: string; prefixes: string[] }[] = [];
    async createJob(i: { bucket: string; prefixes: string[] }) {
      this.created.push(i);
      return "macie-job-1";
    }
    async describeJob(id: string): Promise<MacieJobStatus> {
      return { provider_job_id: id, status: this.status, last_run_error: null };
    }
    async findingsForJob() {
      return [macieRaw(), macieRaw(), { id: "broken" }];
    }
    async testCustomIdentifier() {
      return 7;
    }
  }

  it("runs the job lifecycle against the provider adapter", async () => {
    const macie = new FakeMacie();
    const c = new TestClient({ adapters: { storage: new LocalIntake(), macie, guardduty: new UnavailableGuardDuty(), cloudtrail: new UnavailableCloudTrail() } });
    const job = (await c.post("/api/classification-jobs", "u-analyst", { specimen_ids: ["spc-consent-form"] })).json;
    expect([job.status, job.provider_job_id]).toEqual(["pending", "macie-job-1"]);
    expect(macie.created[0]!.prefixes).toEqual(["intake/org-riverside/spc-consent-form/"]);
    const running = (await c.post(`/api/classification-jobs/${job.id}/refresh`, "u-analyst")).json;
    expect([running.job.status, running.findings_created]).toEqual(["running", 0]); // no premature results
    macie.status = "COMPLETE";
    const done = (await c.post(`/api/classification-jobs/${job.id}/refresh`, "u-analyst")).json;
    expect([done.job.status, done.findings_created, done.findings_duplicate, done.invalid_findings]).toEqual(["complete", 1, 1, 1]);
    const findings = (await c.get("/api/findings?specimen_id=spc-consent-form", "u-analyst")).json.items;
    expect(findings[0].job_id).toBe(job.id);
    expect(findings[0].investigation_id).toBeTruthy();
    const t = (await c.post("/api/custom-identifiers/cid-csmed/test", "u-analyst", { sample_text: "CSMED-123456" })).json;
    expect([t.engine, t.match_count]).toEqual(["amazon_macie", 7]);
  });

  it("refuses to refresh fixture jobs", async () => {
    expect((await new TestClient().post("/api/classification-jobs/job-0007/refresh", "u-analyst")).status).toBe(409);
  });
});

describe("custom identifier and findings", () => {
  it.each([
    ["Clinic ref CSMED-123456 for review", 1],
    ["CSMED-123456 and CSMED-654321 medical reference", 2],
    ["Order number 123456 shipped", 0],
    ["Part code XCSMED-1234567", 0],
    ["Ticket CSM-123456 opened", 0],
  ])("local preview: %s → %i", async (text, count) => {
    const r = (await new TestClient().post("/api/custom-identifiers/cid-csmed/test", "u-analyst", { sample_text: text })).json;
    expect([r.engine, r.match_count]).toEqual(["local_regex_preview", count]);
    expect(r.matches_masked.every((m: string) => m.includes("•"))).toBe(true);
  });

  it("filters findings by provider, severity and detection type", async () => {
    const c = new TestClient();
    const macie = (await c.get("/api/findings?provider=macie", "u-analyst")).json.items;
    expect(macie.length > 0 && macie.every((f: any) => f.provider === "macie")).toBe(true);
    expect((await c.get("/api/findings?severity=high", "u-analyst")).json.items.map((f: any) => f.id)).toEqual(["fnd-macie-0142"]);
    const custom = (await c.get("/api/findings?detection_type=CUSTOM:CSMED_IDENTIFIER", "u-analyst")).json.items.map((f: any) => f.id).sort();
    expect(custom).toEqual(["fnd-macie-0139", "fnd-macie-0142"]);
  });

  it("publishes the upload policy without images", async () => {
    const p = (await new TestClient().get("/api/upload-policy", "u-gp")).json;
    expect(p.extensions).toContain(".pdf");
    expect(p.extensions).not.toContain(".png");
  });
});
