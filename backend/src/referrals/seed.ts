/** Deterministic fixture referral for the flagship "Consent & Secure Referral" scenario. */
import type { Blob } from "../data/store";
import { accessConsent, documentReference, organization, patient, practitioner, serviceRequest } from "./fhir";

export function fixtureReferral(): Blob {
  const created = "2026-11-17T22:12:00.000Z";
  return {
    id: "ref-142",
    org_id: "org-riverside",
    kind: "referral",
    specimen_id: "spc-referral-letter",
    case_id: "CS-2026-0142",
    patient_id: "SYN-PATIENT-0142",
    requester_id: "u-gp",
    performer_id: "u-specialist",
    created_at: created,
    created_by: "u-gp",
    provenance: "synthetic_fixture",
    resources: {
      organization: organization("org-riverside", "Riverside Health Laboratory — Demonstration Environment"),
      requester: practitioner("u-gp", "Dr Morgan Reyes (synthetic GP)"),
      performer: practitioner("u-specialist", "Dr Riley Tanaka (synthetic specialist)"),
      patient: patient("SYN-PATIENT-0142"),
      service_request: serviceRequest({ id: "sr-142", patientId: "SYN-PATIENT-0142", requesterId: "u-gp", performerId: "u-specialist", authoredOn: created, reason: "Specialist opinion requested (synthetic scenario)" }),
      document_reference: documentReference({ id: "doc-142", patientId: "SYN-PATIENT-0142", authorId: "u-gp", serviceRequestId: "sr-142", date: "2026-11-17T22:14:03.000Z", title: "Referral_Letter.pdf", contentType: "application/pdf", size: 96512 }),
      consents: [accessConsent({ id: "consent-grant-142-specialist", patientId: "SYN-PATIENT-0142", granteeId: "u-specialist", documentId: "doc-142", start: "2026-11-17T22:35:00.000Z", end: "2027-11-17T22:35:00.000Z", active: true, dateTime: "2026-11-17T22:35:00.000Z" })],
    },
  };
}
