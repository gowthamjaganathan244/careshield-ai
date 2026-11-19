/**
 * Consent & Secure Referral (synthetic, FHIR R4-compatible).
 *
 * Every access request is evaluated against the CURRENT grant state in the store —
 * never a JWT claim — so a withdrawal takes effect on the very next request.
 * Limits (documented): withdrawal cannot erase copies already downloaded, and any
 * previously issued presigned URL would stay valid until expiry, which is why this
 * workflow uses application-mediated access and issues no reusable links.
 */
import { z } from "zod";
import type { Blob } from "../../data/store";
import type { ReferralAccessGrant, Specimen } from "../../models";
import { parseBody, Reply, type Router } from "../../http/router";
import { hasRole } from "../../security/auth";
import { accessConsent, documentReference, organization, patient, practitioner, serviceRequest, validateFhir, type FhirResource } from "../../referrals/fhir";
import { ApiError, notFound } from "../../utils/errors";
import { hex, newId, nowIso } from "../../utils/ids";
import { context, type Ctx } from "../context";
import { audit, recordEvent } from "../records";

interface Referral extends Blob {
  kind: "referral";
  specimen_id: string;
  case_id: string | null;
  patient_id: string;
  requester_id: string;
  performer_id: string;
  created_at: string;
  created_by: string;
  provenance: string;
  resources: {
    organization: FhirResource;
    requester: FhirResource;
    performer: FhirResource;
    patient: FhirResource;
    service_request: FhirResource;
    document_reference: FhirResource;
    consents: FhirResource[];
  };
}

const allResources = (r: Referral) => [r.resources.organization, r.resources.requester, r.resources.performer, r.resources.patient, r.resources.service_request, r.resources.document_reference, ...r.resources.consents];

async function getReferral(ctx: Ctx, id: string): Promise<Referral> {
  const r = (await ctx.store.blobs.get(id)) as Referral | undefined;
  if (!r || r.kind !== "referral") throw notFound();
  await ctx.require("referral:read", r.id, r.org_id, { caseId: r.case_id });
  const p = ctx.principal;
  // Scope: security/clinic roles see all; clinicians see referrals they are party to.
  if (!hasRole(p, "security_admin", "security_analyst", "clinic_admin") && p.id !== r.requester_id && p.id !== r.performer_id) throw notFound();
  return r;
}

function canManage(ctx: Ctx, r: Referral) {
  return hasRole(ctx.principal, "security_admin", "clinic_admin") || ctx.principal.id === r.requester_id;
}

async function referralEvent(ctx: Ctx, r: Referral, type: string, summary: string, opts: { actor?: string; resource?: string; evidence?: string[] } = {}) {
  const now = nowIso();
  return recordEvent(ctx.store, {
    org_id: r.org_id, case_id: r.case_id, correlation_id: ctx.correlationId, type, source: "application", occurred_at: now, ingested_at: now,
    summary, actor: opts.actor ?? ctx.principal.id, resource: opts.resource ?? r.id, evidence_ids: opts.evidence ?? [],
  });
}

function syntheticReferralPdf(id: string): Uint8Array {
  return new TextEncoder().encode(`%PDF-1.4\n% SYNTHETIC REFERRAL ${id} - NOT A REAL PATIENT - CareShield demonstration\n%%EOF\n`);
}

export function registerReferrals(r: Router) {
  r.add("GET", "/api/referrals", async (req, deps) => {
    const ctx = await context(req, deps);
    await ctx.requireOrgAction("referral:read");
    const p = ctx.principal;
    const [blobs, grants] = await Promise.all([ctx.store.blobs.listByOrg(p.org_id), ctx.store.grants.listByOrg(p.org_id)]);
    return (blobs.filter((b) => b.kind === "referral") as Referral[])
      .filter((x) => hasRole(p, "security_admin", "security_analyst", "clinic_admin") || p.id === x.requester_id || p.id === x.performer_id)
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .map((x) => ({
        id: x.id, specimen_id: x.specimen_id, case_id: x.case_id, patient_id: x.patient_id, requester_id: x.requester_id, performer_id: x.performer_id,
        created_at: x.created_at, provenance: x.provenance, grants: grants.filter((g) => g.specimen_id === x.specimen_id),
      }));
  });

  r.add("POST", "/api/referrals", async (req, deps) => {
    const ctx = await context(req, deps);
    await ctx.requireOrgAction("referral:create");
    const body = parseBody(req, z.object({ specialist_id: z.string().max(64), reason: z.string().trim().min(3).max(300) }));
    const specialist = await ctx.store.users.get(body.specialist_id);
    if (!specialist || specialist.org_id !== ctx.principal.org_id || !specialist.roles.includes("specialist")) throw new ApiError(422, "invalid_specialist", "Recipient must be a specialist in your organisation");
    const id = `ref-${hex(8)}`;
    const patientId = `SYN-PATIENT-${hex(4).toUpperCase()}`;
    const specimenId = `spc-${hex(12)}`;
    const now = nowIso();
    const storage = deps.adapters.storage;
    const key = `intake/${ctx.principal.org_id}/${specimenId}/Referral_${id}.pdf`;
    const body0 = syntheticReferralPdf(id);
    const put = await storage.putObject(key, body0, "application/pdf");
    const provenance = storage.live ? "live_aws" : "application";
    const spec: Specimen = {
      id: specimenId, org_id: ctx.principal.org_id, filename: `Referral_${id}.pdf`, content_type: "application/pdf", size_bytes: body0.length, pages: 1,
      sha256: "synthetic", bucket: storage.bucket, object_key: key, kind: "referral_letter", uploaded_by: ctx.principal.id, uploaded_at: now,
      classification_status: "not_scanned",
      encryption: { algorithm: put.sse_algorithm === "aws:kms" ? "aws:kms" : "unknown", kms_key_ref: put.kms_key_id, bucket_key_enabled: storage.live ? true : null, verified: storage.live, provenance },
      owner_id: ctx.principal.id, provenance,
    };
    await ctx.store.specimens.put(spec);
    const caseId = `CS-${now.slice(0, 4)}-${hex(4).toUpperCase()}`;
    await ctx.store.investigations.put({
      id: caseId, org_id: ctx.principal.org_id, title: `Secure referral ${id}`, specimen_id: specimenId, finding_ids: [], finding_source: "application",
      priority: "p4", owner_id: "u-analyst", state: "open", created_at: now, last_activity_at: now, scenario: "consent_secure_referral", provenance: "application",
    });
    const gp = (await ctx.store.users.get(ctx.principal.id))!;
    const referral: Referral = {
      id, org_id: ctx.principal.org_id, kind: "referral", specimen_id: specimenId, case_id: caseId, patient_id: patientId, requester_id: gp.id, performer_id: specialist.id,
      created_at: now, created_by: gp.id, provenance,
      resources: {
        organization: organization(gp.org_id, (await ctx.store.organisations.get(gp.org_id))?.name ?? gp.org_id),
        requester: practitioner(gp.id, gp.display_name),
        performer: practitioner(specialist.id, specialist.display_name),
        patient: patient(patientId),
        service_request: serviceRequest({ id: `sr-${id}`, patientId, requesterId: gp.id, performerId: specialist.id, authoredOn: now, reason: body.reason }),
        document_reference: documentReference({ id: `doc-${id}`, patientId, authorId: gp.id, serviceRequestId: `sr-${id}`, date: now, title: spec.filename, contentType: "application/pdf", size: body0.length }),
        consents: [],
      },
    };
    const validation = allResources(referral).map(validateFhir);
    if (validation.some((v) => !v.valid)) throw new ApiError(500, "fhir_validation_failed", "Generated referral resources failed FHIR R4 schema validation");
    await ctx.store.blobs.put(referral);
    await referralEvent(ctx, referral, "referral.created", `Synthetic referral ${id} created and stored (${storage.live ? "S3 SSE-KMS" : "local intake, not S3"})`);
    await audit(ctx, "referral:create", id, "success", { caseId });
    return new Reply(201, { referral, validation });
  });

  r.add("GET", "/api/referrals/{id}", async (req, deps) => {
    const ctx = await context(req, deps);
    const ref = await getReferral(ctx, req.params.id!);
    const [grants, decisions, events] = await Promise.all([ctx.store.grants.listByOrg(ref.org_id), ctx.store.decisions.listByOrg(ref.org_id), ctx.store.events.listByOrg(ref.org_id)]);
    return {
      referral: ref,
      validation: allResources(ref).map(validateFhir),
      grants: grants.filter((g) => g.specimen_id === ref.specimen_id),
      decisions: decisions.filter((d) => d.resource_id === ref.specimen_id).sort((a, b) => a.evaluated_at.localeCompare(b.evaluated_at)),
      events: events.filter((e) => e.resource === ref.id || e.resource === ref.specimen_id || (ref.case_id && e.case_id === ref.case_id && e.type.startsWith("access."))).sort((a, b) => a.occurred_at.localeCompare(b.occurred_at)),
      limitations: [
        "Withdrawal cannot erase copies already downloaded by an authorised recipient.",
        "Presigned URLs remain valid until expiry, so this workflow issues none; access is mediated by the API on every request.",
        "The Consent resource models the application access policy, not a legal consent determination.",
      ],
    };
  });

  r.add("POST", "/api/referrals/{id}/grants", async (req, deps) => {
    const ctx = await context(req, deps);
    const ref = await getReferral(ctx, req.params.id!);
    await ctx.require("referral:grant", ref.id, ref.org_id, { caseId: ref.case_id });
    if (!canManage(ctx, ref)) throw new ApiError(403, "forbidden", "Only the referring clinician or a clinic/security administrator can grant access");
    const body = parseBody(req, z.object({ grantee_id: z.string().max(64), purpose: z.string().trim().min(3).max(200), valid_days: z.number().int().min(1).max(30).default(14) }));
    const grantee = await ctx.store.users.get(body.grantee_id);
    if (!grantee || grantee.org_id !== ref.org_id || !grantee.roles.includes("specialist")) throw new ApiError(422, "invalid_grantee", "Access can only be granted to a specialist in your organisation");
    const now = new Date();
    const grant: ReferralAccessGrant = {
      id: newId("grant", 10), org_id: ref.org_id, specimen_id: ref.specimen_id, grantor_id: ctx.principal.id, grantee_id: grantee.id, purpose: body.purpose,
      permissions: ["read"], valid_from: now.toISOString(), valid_until: new Date(now.getTime() + body.valid_days * 86_400_000).toISOString(),
      status: "active", withdrawn_at: null, withdrawn_by: null, provenance: "application",
    };
    await ctx.store.grants.put(grant);
    const consent = accessConsent({ id: `consent-${grant.id}`, patientId: ref.patient_id, granteeId: grantee.id, documentId: String(ref.resources.document_reference.id), start: grant.valid_from, end: grant.valid_until, active: true, dateTime: grant.valid_from });
    await ctx.store.blobs.put({ ...ref, resources: { ...ref.resources, consents: [...ref.resources.consents, consent] } });
    await referralEvent(ctx, ref, "access.granted", `Read access granted to ${grantee.id} for ${body.valid_days} day(s)`, { resource: grant.id });
    return new Reply(201, { grant, consent, validation: validateFhir(consent) });
  });

  r.add("POST", "/api/referrals/{id}/grants/{grantId}/withdraw", async (req, deps) => {
    const ctx = await context(req, deps);
    const ref = await getReferral(ctx, req.params.id!);
    await ctx.require("referral:withdraw", ref.id, ref.org_id, { caseId: ref.case_id });
    if (!canManage(ctx, ref)) throw new ApiError(403, "forbidden", "Only the referring clinician or a clinic/security administrator can withdraw access");
    parseBody(req, z.object({ reason: z.string().trim().min(3).max(300) }));
    const grant = await ctx.store.grants.get(req.params.grantId!);
    if (!grant || grant.specimen_id !== ref.specimen_id) throw notFound();
    if (grant.status !== "active") throw new ApiError(409, "not_active", "This grant is not active");
    const updated: ReferralAccessGrant = { ...grant, status: "withdrawn", withdrawn_at: nowIso(), withdrawn_by: ctx.principal.id };
    await ctx.store.grants.put(updated);
    const consents = ref.resources.consents.map((c) => (c.id === `consent-${grant.id}` ? accessConsent({ id: c.id, patientId: ref.patient_id, granteeId: grant.grantee_id, documentId: String(ref.resources.document_reference.id), start: grant.valid_from, end: updated.withdrawn_at!, active: false, dateTime: updated.withdrawn_at! }) : c));
    await ctx.store.blobs.put({ ...ref, resources: { ...ref.resources, consents } });
    await referralEvent(ctx, ref, "access.withdrawn", `Access withdrawn from ${grant.grantee_id}`, { resource: grant.id });
    return updated;
  });

  /** Application-mediated document access: authorised fresh on every request. */
  r.add("POST", "/api/referrals/{id}/access", async (req, deps) => {
    const ctx = await context(req, deps);
    const ref = (await ctx.store.blobs.get(req.params.id!)) as Referral | undefined;
    if (!ref || ref.kind !== "referral" || ref.org_id !== ctx.principal.org_id) throw notFound();
    const spec = await ctx.store.specimens.get(ref.specimen_id);
    if (!spec) throw notFound();
    const d = await deps.authz.evaluate({ principal: ctx.principal, action: "document:view", resourceId: spec.id, resourceOrg: spec.org_id, correlationId: ctx.correlationId, specimen: spec });
    await deps.authz.record(d, ref.case_id);
    const evId = `EV-${hex(8).toUpperCase()}`;
    if (ref.case_id)
      await ctx.store.evidence.put({ id: evId, org_id: ref.org_id, case_id: ref.case_id, kind: "authorisation_decision", target_id: d.id, label: "Authorisation decision", summary: `${ctx.principal.id} document:view → ${d.decision.toUpperCase()} (${d.reasons.join(", ")})`, provenance: "application" });
    if (d.decision === "deny") {
      await referralEvent(ctx, ref, "access.denied", `${ctx.principal.id} read request DENIED — ${d.reasons.join(", ")}`, { resource: spec.id, evidence: ref.case_id ? [evId] : [] });
      throw new ApiError(403, "access_denied", "Access to this referral is not currently authorised");
    }
    await referralEvent(ctx, ref, "access.evaluated", `${ctx.principal.id} read request ALLOWED via ${d.grant_id ?? d.reasons[0]}`, { resource: spec.id, evidence: ref.case_id ? [evId] : [] });
    return {
      decision: d,
      document: { filename: spec.filename, content_type: spec.content_type, size_bytes: spec.size_bytes, delivery: "application_mediated" },
      note: deps.adapters.storage.live
        ? "The API streams the object only after this check; no reusable presigned URL is issued."
        : "Synthetic mode: document content is not delivered.",
    };
  });
}
