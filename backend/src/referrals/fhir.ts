/**
 * Synthetic, FHIR R4-compatible referral resources and validation.
 *
 * Resources are validated against a subset of the official HL7 FHIR R4 JSON Schema
 * (see scripts/build-fhir-subset.mjs). JSON Schema validation checks structure and
 * enumerations encoded in the schema; it does NOT check every terminology binding
 * (many `code` elements are syntax-checked only) and does NOT evaluate FHIRPath
 * invariants or profiles. This is FHIR-compatible structure, not certified interoperability.
 *
 * Every resource is tagged HTEST ("test health data"). The Consent resource models the
 * CareShield *application access policy* for the demo — not a legal consent determination.
 */
import Ajv, { type ValidateFunction } from "ajv";
import draft06 from "ajv/dist/refs/json-schema-draft-06.json";
import subset from "./fhir-r4-subset.schema.json";

export type FhirResource = { resourceType: string; id: string } & Record<string, unknown>;

const SCHEMA_ID = "https://careshield.example/fhir-r4-subset.schema.json";
let ajv: Ajv | undefined;
const validators = new Map<string, ValidateFunction>();

function validatorFor(resourceType: string): ValidateFunction {
  if (!ajv) {
    ajv = new Ajv({ strict: false, allErrors: true, validateSchema: false });
    ajv.addMetaSchema(draft06);
    ajv.addSchema(subset as object, SCHEMA_ID);
  }
  let v = validators.get(resourceType);
  if (!v) {
    const fn = ajv.getSchema(`${SCHEMA_ID}#/definitions/${resourceType}`);
    if (!fn) throw new Error(`No FHIR R4 schema for ${resourceType}`);
    v = fn;
    validators.set(resourceType, v);
  }
  return v;
}

export interface FhirValidation {
  resourceType: string;
  id: string;
  valid: boolean;
  errors: string[];
}

export function validateFhir(resource: FhirResource): FhirValidation {
  const v = validatorFor(resource.resourceType);
  const valid = Boolean(v(resource));
  return {
    resourceType: resource.resourceType,
    id: resource.id,
    valid,
    errors: valid ? [] : (v.errors ?? []).slice(0, 10).map((e) => `${e.instancePath || "/"} ${e.message ?? "invalid"}`),
  };
}

// --------------------------------------------------------------------------- builders

const HTEST = { system: "http://terminology.hl7.org/CodeSystem/v3-ActReason", code: "HTEST", display: "test health data" };
const RESTRICTED = { system: "http://terminology.hl7.org/CodeSystem/v3-Confidentiality", code: "R", display: "restricted" };
const meta = () => ({ security: [HTEST], tag: [{ system: "https://careshield.example/synthetic", code: "synthetic", display: "Synthetic demonstration data" }] });
const ref = (type: string, id: string, display?: string) => ({ reference: `${type}/${id}`, ...(display ? { display } : {}) });

export function organization(id: string, name: string): FhirResource {
  return { resourceType: "Organization", id, meta: meta(), active: true, name };
}

export function practitioner(id: string, display: string): FhirResource {
  return { resourceType: "Practitioner", id, meta: meta(), active: true, name: [{ text: display }] };
}

/** Synthetic patient: pseudonymous; no realistic identifiers or demographics. */
export function patient(id: string): FhirResource {
  return {
    resourceType: "Patient", id, meta: meta(), active: true,
    identifier: [{ system: "https://careshield.example/synthetic/patient", value: id }],
    name: [{ text: `Synthetic Patient ${id.slice(-4)}` }],
  };
}

export function serviceRequest(o: { id: string; patientId: string; requesterId: string; performerId: string; authoredOn: string; reason: string }): FhirResource {
  return {
    resourceType: "ServiceRequest", id: o.id, meta: meta(), status: "active", intent: "order", priority: "routine",
    category: [{ text: "Specialist referral" }], code: { text: "Specialist referral (synthetic)" },
    subject: ref("Patient", o.patientId), authoredOn: o.authoredOn,
    requester: ref("Practitioner", o.requesterId), performer: [ref("Practitioner", o.performerId)],
    reasonCode: [{ text: o.reason }],
  };
}

export function documentReference(o: { id: string; patientId: string; authorId: string; serviceRequestId: string; date: string; title: string; contentType: string; size: number }): FhirResource {
  return {
    resourceType: "DocumentReference", id: o.id, meta: meta(), status: "current", docStatus: "final",
    type: { text: "Referral letter" }, subject: ref("Patient", o.patientId), date: o.date, author: [ref("Practitioner", o.authorId)],
    securityLabel: [{ coding: [RESTRICTED] }],
    // Storage location is intentionally not exposed as a URL; access is application-mediated.
    content: [{ attachment: { contentType: o.contentType, size: o.size, title: o.title } }],
    context: { related: [ref("ServiceRequest", o.serviceRequestId)] },
  };
}

export function accessConsent(o: { id: string; patientId: string; granteeId: string; documentId: string; start: string; end: string; active: boolean; dateTime: string }): FhirResource {
  return {
    resourceType: "Consent", id: o.id, meta: meta(), status: o.active ? "active" : "inactive",
    scope: { coding: [{ system: "http://terminology.hl7.org/CodeSystem/consentscope", code: "patient-privacy" }] },
    category: [{ text: "CareShield application access authorisation (synthetic)" }],
    patient: ref("Patient", o.patientId), dateTime: o.dateTime,
    policyRule: { text: "CareShield application-level access policy for a synthetic referral. Not a legal consent determination." },
    provision: {
      type: o.active ? "permit" : "deny",
      period: { start: o.start, end: o.end },
      actor: [{ role: { coding: [{ system: "http://terminology.hl7.org/CodeSystem/v3-ParticipationType", code: "PRCP", display: "primary information recipient" }] }, reference: ref("Practitioner", o.granteeId) }],
      action: [{ coding: [{ system: "http://terminology.hl7.org/CodeSystem/consentaction", code: "access" }] }],
      data: [{ meaning: "instance", reference: ref("DocumentReference", o.documentId) }],
    },
  };
}
