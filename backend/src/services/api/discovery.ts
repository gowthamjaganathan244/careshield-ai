/** Privacy Discovery: secure upload, Macie classification jobs, findings, custom identifiers. */
import { createHash } from "node:crypto";
import { z } from "zod";
import type { ClassificationJob, SecurityFinding, Specimen } from "../../models";
import { FindingProvider, Severity } from "../../models";
import { ingestFinding } from "../../events/ingest";
import { InvalidFinding, normaliseMacie } from "../../events/normalise";
import { LimitCursor, parseBody, parseQuery, Reply, type Router } from "../../http/router";
import { ApiError, notFound } from "../../utils/errors";
import { hex, newId, nowIso } from "../../utils/ids";
import { paginate } from "../../utils/pagination";
import { ALLOWED, validateContent, validateDeclared, type DeclaredUpload } from "../../validation/upload";
import { LocalIntake } from "../adapters";
import { context, type Ctx } from "../context";
import { appEvent, audit } from "../records";

interface PendingUpload {
  id: string;
  org_id: string;
  kind: "pending_upload";
  specimen_id: string;
  user_id: string;
  key: string;
  declared: DeclaredUpload;
  expires_at: string;
  [k: string]: unknown;
}

async function pending(ctx: Ctx, uploadId: string): Promise<PendingUpload> {
  const p = (await ctx.store.blobs.get(uploadId)) as PendingUpload | undefined;
  if (!p || p.kind !== "pending_upload" || p.org_id !== ctx.principal.org_id || p.user_id !== ctx.principal.id)
    throw new ApiError(404, "not_found", "Upload authorisation not found");
  if (p.expires_at < nowIso()) throw new ApiError(410, "upload_expired", "Upload authorisation has expired");
  return p;
}

const UploadRequest = z.object({
  filename: z.string().min(1).max(128),
  content_type: z.string().min(1).max(128),
  size_bytes: z.number().int().positive(),
});
const CreateJob = z.object({ specimen_ids: z.array(z.string().regex(/^spc-[a-z0-9-]{3,40}$/)).min(1).max(20) });
const MACIE_STATUS: Record<string, ClassificationJob["status"]> = {
  RUNNING: "running", IDLE: "pending", PAUSED: "running", USER_PAUSED: "running", COMPLETE: "complete", CANCELLED: "cancelled",
};
const mask = (v: string) => (v.length > 8 ? v.slice(0, 6) + "•".repeat(Math.max(0, v.length - 8)) + v.slice(-2) : "•".repeat(v.length));

export function registerDiscovery(r: Router) {
  r.add("GET", "/api/upload-policy", async (req, deps) => {
    const ctx = await context(req, deps);
    await ctx.requireOrgAction("document:list");
    return {
      extensions: Object.keys(ALLOWED).sort(),
      max_bytes: deps.settings.maxUploadBytes,
      note: "Formats Amazon Macie can classify. Images are not accepted: Macie does not perform OCR.",
    };
  });

  r.add("POST", "/api/documents/upload-requests", async (req, deps) => {
    const ctx = await context(req, deps);
    await ctx.requireOrgAction("document:upload");
    const body = parseBody(req, UploadRequest);
    const declared = validateDeclared(body.filename, body.content_type, body.size_bytes, deps.settings.maxUploadBytes);
    const uploadId = `upl-${hex(32)}`;
    const specimenId = `spc-${hex(12)}`;
    // Server-chosen key: the caller cannot choose the destination prefix.
    const key = `intake/${ctx.principal.org_id}/${specimenId}/${declared.filename.replaceAll(" ", "_")}`;
    const target = await deps.adapters.storage.uploadTarget(key, declared.content_type, declared.size_bytes, uploadId, req.baseUrl);
    const p: PendingUpload = {
      id: uploadId, org_id: ctx.principal.org_id, kind: "pending_upload", specimen_id: specimenId, user_id: ctx.principal.id,
      key, declared, expires_at: target.expires_at,
    };
    await ctx.store.blobs.put(p);
    await audit(ctx, "document:upload_authorised", specimenId, "success");
    return new Reply(201, { upload_id: uploadId, specimen_id: specimenId, ...target, max_bytes: declared.size_bytes });
  });

  // Synthetic-mode stand-in for the S3 presigned POST. Never available in AWS mode.
  r.add("PUT", "/api/local-intake/{id}", async (req, deps) => {
    const storage = deps.adapters.storage;
    if (!(storage instanceof LocalIntake)) throw notFound();
    const ctx = await context(req, deps);
    const p = await pending(ctx, req.params.id!);
    const body = req.rawBody ?? Buffer.alloc(0);
    if (body.length !== p.declared.size_bytes) throw new ApiError(422, "size_mismatch", "Uploaded size does not match the authorised size");
    if ((req.headers["content-type"] ?? "").split(";")[0] !== p.declared.content_type)
      throw new ApiError(422, "content_type_mismatch", "Uploaded content type does not match the authorisation");
    storage.put(p.key, new Uint8Array(body), p.declared.content_type);
    return new Reply(204);
  });

  r.add(
    "POST",
    "/api/documents/confirm",
    async (req, deps) => {
      const ctx = await context(req, deps);
      await ctx.requireOrgAction("document:upload");
      const { upload_id } = parseBody(req, z.object({ upload_id: z.string().regex(/^upl-[0-9a-f]{32}$/) }));
      const p = await pending(ctx, upload_id);
      const d = p.declared;
      const storage = deps.adapters.storage;
      const info = await storage.head(p.key);
      if (!info) throw new ApiError(409, "upload_incomplete", "The file has not been received yet");
      const reject = async (e: ApiError) => {
        await audit(ctx, "document:upload_rejected", p.specimen_id, "failure");
        throw e;
      };
      if (info.size_bytes !== d.size_bytes) await reject(new ApiError(422, "size_mismatch", "Stored object size does not match the authorised size"));
      if (storage.live && info.sse_algorithm !== "aws:kms") await reject(new ApiError(422, "encryption_missing", "Stored object is not encrypted with SSE-KMS"));
      const small = [".csv", ".txt", ".json", ".docx"].includes(d.extension) && d.size_bytes <= 2 * 1024 * 1024;
      const full = small ? await storage.read(p.key, d.size_bytes) : undefined;
      try {
        validateContent(d, await storage.read(p.key, 1024), full);
      } catch (e) {
        if (e instanceof ApiError) await reject(e);
        throw e;
      }
      const provenance = storage.live ? "live_aws" : "application";
      const spec: Specimen = {
        id: p.specimen_id, org_id: ctx.principal.org_id, filename: d.filename, content_type: d.content_type, size_bytes: d.size_bytes, pages: 1,
        sha256: full ? createHash("sha256").update(full).digest("hex") : "computed-by-s3-checksum",
        bucket: storage.bucket, object_key: p.key, kind: d.filename.toLowerCase().includes("referral") ? "referral_letter" : "other",
        uploaded_by: ctx.principal.id, uploaded_at: nowIso(), classification_status: "not_scanned",
        encryption: { algorithm: info.sse_algorithm === "aws:kms" ? "aws:kms" : "unknown", kms_key_ref: info.kms_key_id, bucket_key_enabled: null, verified: storage.live, provenance },
        owner_id: ctx.principal.id, provenance,
      };
      await ctx.store.specimens.put(spec);
      await ctx.store.blobs.put({ ...p, kind: "consumed_upload", expires_at: nowIso() });
      await appEvent(ctx, "document.uploaded", `${spec.filename} uploaded to ${storage.live ? "private S3 intake" : "local intake (not S3)"}`, spec.id);
      await audit(ctx, "document:upload", spec.id, "success");
      return spec;
    },
    201,
  );

  r.add(
    "POST",
    "/api/classification-jobs",
    async (req, deps) => {
      const ctx = await context(req, deps);
      await ctx.requireOrgAction("classification:request");
      const { specimen_ids } = parseBody(req, CreateJob);
      const specs: Specimen[] = [];
      for (const id of new Set(specimen_ids)) {
        const s = await ctx.store.specimens.get(id);
        if (!s || s.org_id !== ctx.principal.org_id) throw notFound();
        if (s.content_type.startsWith("image/")) throw new ApiError(422, "unsupported_type", `${s.filename} is an image; Macie cannot classify images`);
        specs.push(s);
      }
      const jobId = newId("job", 8);
      const cids = (await ctx.store.customIdentifiers.listByOrg(ctx.principal.org_id)).filter((c) => c.provider_identifier_id);
      let providerJobId: string;
      try {
        providerJobId = await deps.adapters.macie.createJob({
          name: `careshield-${jobId}`, bucket: specs[0]!.bucket, prefixes: specs.map((s) => s.object_key.slice(0, s.object_key.lastIndexOf("/") + 1)),
          customIdentifierIds: cids.map((c) => c.provider_identifier_id!), clientToken: jobId,
        });
      } catch (e) {
        await audit(ctx, "classification:request", specs.map((s) => s.id).join(","), "failure");
        throw e;
      }
      const job: ClassificationJob = {
        id: jobId, org_id: ctx.principal.org_id, provider_job_id: providerJobId, name: `Targeted: ${specs.map((s) => s.filename).join(", ")}`.slice(0, 200),
        status: "pending", specimen_ids: specs.map((s) => s.id), custom_identifier_ids: cids.map((c) => c.id), created_by: ctx.principal.id,
        created_at: nowIso(), completed_at: null, objects_scanned: null, objects_unsupported: null, status_reason: null, provenance: "live_aws",
      };
      await ctx.store.jobs.put(job);
      for (const s of specs) await ctx.store.specimens.put({ ...s, classification_status: "pending" });
      await appEvent(ctx, "classification.requested", `Macie job ${providerJobId} requested`, job.id);
      return job;
    },
    201,
  );

  r.add("GET", "/api/classification-jobs", async (req, deps) => {
    const ctx = await context(req, deps);
    await ctx.requireOrgAction("classification:read");
    const q = parseQuery(req, LimitCursor);
    return paginate((await ctx.store.jobs.listByOrg(ctx.principal.org_id)).sort((a, b) => b.created_at.localeCompare(a.created_at)), q.limit, q.cursor);
  });

  /** Poll Macie for real status; import findings only once the job reports COMPLETE. */
  r.add("POST", "/api/classification-jobs/{id}/refresh", async (req, deps) => {
    const ctx = await context(req, deps);
    await ctx.requireOrgAction("classification:read");
    const job = await ctx.store.jobs.get(req.params.id!);
    if (!job || job.org_id !== ctx.principal.org_id) throw notFound();
    if (job.provenance !== "live_aws" || !job.provider_job_id) throw new ApiError(409, "not_refreshable", "This job is a synthetic fixture and has no provider job to refresh");
    const status = await deps.adapters.macie.describeJob(job.provider_job_id);
    const updated: ClassificationJob = { ...job, status: MACIE_STATUS[status.status] ?? "pending", status_reason: status.last_run_error };
    let created = 0, dup = 0, invalid = 0; // prettier-ignore
    if (updated.status === "complete") {
      updated.completed_at ??= nowIso();
      await ctx.store.jobs.put(updated); // so ingestion can map provider → CareShield job ID
      for (const raw of await deps.adapters.macie.findingsForJob(job.provider_job_id)) {
        let f: SecurityFinding;
        try {
          f = normaliseMacie(raw, ctx.principal.org_id, "live_aws");
        } catch (e) {
          if (e instanceof InvalidFinding) {
            invalid++;
            continue;
          }
          throw e;
        }
        const res = await ingestFinding(ctx.store, f);
        if (res.outcome === "created") created++;
        else dup++;
      }
      const withFindings = new Set((await ctx.store.findings.listByOrg(job.org_id)).filter((f) => f.job_id === job.id).map((f) => f.specimen_id));
      for (const id of job.specimen_ids) {
        const s = await ctx.store.specimens.get(id);
        if (s && !withFindings.has(id) && (s.classification_status === "pending" || s.classification_status === "running"))
          await ctx.store.specimens.put({ ...s, classification_status: "no_findings" });
      }
    } else if (updated.status === "running") {
      for (const id of job.specimen_ids) {
        const s = await ctx.store.specimens.get(id);
        if (s?.classification_status === "pending") await ctx.store.specimens.put({ ...s, classification_status: "running" });
      }
    }
    await ctx.store.jobs.put(updated);
    return { job: updated, findings_created: created, findings_duplicate: dup, invalid_findings: invalid };
  });

  r.add("GET", "/api/findings", async (req, deps) => {
    const ctx = await context(req, deps);
    await ctx.requireOrgAction("finding:read");
    const q = parseQuery(
      req,
      LimitCursor.extend({
        provider: FindingProvider.optional(),
        severity: Severity.optional(),
        specimen_id: z.string().max(64).optional(),
        detection_type: z.string().max(64).optional(),
      }),
    );
    const items = (await ctx.store.findings.listByOrg(ctx.principal.org_id))
      .filter(
        (f) =>
          (!q.provider || f.provider === q.provider) &&
          (!q.severity || f.provider_severity === q.severity) &&
          (!q.specimen_id || f.specimen_id === q.specimen_id) &&
          (!q.detection_type || f.detections.some((d) => d.type === q.detection_type)),
      )
      .sort((a, b) => b.last_observed_at.localeCompare(a.last_observed_at));
    return paginate(items, q.limit, q.cursor);
  });

  r.add("GET", "/api/findings/{id}", async (req, deps) => {
    const ctx = await context(req, deps);
    const f = await ctx.store.findings.get(req.params.id!);
    if (!f) throw notFound();
    await ctx.require("finding:read", f.id, f.org_id, { caseId: f.investigation_id });
    return f;
  });

  r.add("GET", "/api/custom-identifiers", async (req, deps) => {
    const ctx = await context(req, deps);
    await ctx.requireOrgAction("classification:read");
    return ctx.store.customIdentifiers.listByOrg(ctx.principal.org_id);
  });

  r.add("POST", "/api/custom-identifiers/{id}/test", async (req, deps) => {
    const ctx = await context(req, deps);
    await ctx.requireOrgAction("classification:read");
    const cid = await ctx.store.customIdentifiers.get(req.params.id!);
    if (!cid || cid.org_id !== ctx.principal.org_id) throw notFound();
    const { sample_text } = parseBody(req, z.object({ sample_text: z.string().min(1).max(1000) }));
    const keywordPresent = cid.keywords.some((k) => sample_text.toLowerCase().includes(k.toLowerCase()));
    // Macie regexes use \b and \d which are JavaScript-compatible for this identifier.
    const matches = [...sample_text.matchAll(new RegExp(cid.regex, "g"))].map((m) => m[0]);
    if (deps.adapters.macie.live) {
      const count = await deps.adapters.macie.testCustomIdentifier({ regex: cid.regex, keywords: cid.keywords, maxDistance: cid.maximum_match_distance, sample: sample_text });
      return { identifier_id: cid.id, engine: "amazon_macie", match_count: count, keyword_present: keywordPresent, matches_masked: matches.map(mask).slice(0, 10), note: "Match count from Macie TestCustomDataIdentifier." };
    }
    return {
      identifier_id: cid.id, engine: "local_regex_preview", match_count: keywordPresent ? matches.length : 0, keyword_present: keywordPresent,
      matches_masked: matches.map(mask).slice(0, 10),
      note: "Local preview only — not Amazon Macie. Proximity (maximum match distance) is not evaluated locally.",
    };
  });
}
