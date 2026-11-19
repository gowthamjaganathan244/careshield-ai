/**
 * Domain models (Zod) — the single source of truth for API contracts.
 * Every resource carries org_id for explicit scoping and a provenance label so
 * synthetic fixtures can never be presented as live AWS evidence.
 */
import { z } from "zod";

export const Provenance = z.enum(["live_aws", "aws_sample", "synthetic_fixture", "application"]);
export type Provenance = z.infer<typeof Provenance>;

export const Role = z.enum(["security_admin", "security_analyst", "clinic_admin", "referring_clinician", "specialist"]);
export type Role = z.infer<typeof Role>;

const iso = z.string(); // ISO-8601 timestamps (UTC)

export const Organisation = z.object({ id: z.string(), name: z.string(), synthetic: z.boolean() });
export type Organisation = z.infer<typeof Organisation>;

export const User = z.object({
  id: z.string(),
  org_id: z.string(),
  display_name: z.string(),
  email: z.string(),
  roles: z.array(Role),
  mfa_enrolled: z.boolean(),
});
export type User = z.infer<typeof User>;

export const ClassificationStatus = z.enum(["not_scanned", "pending", "running", "classified", "no_findings", "unsupported", "failed"]);
export type ClassificationStatus = z.infer<typeof ClassificationStatus>;

export const EncryptionInfo = z.object({
  algorithm: z.enum(["aws:kms", "AES256", "unknown"]),
  kms_key_ref: z.string().nullable(),
  bucket_key_enabled: z.boolean().nullable(),
  verified: z.boolean(),
  provenance: Provenance,
});
export type EncryptionInfo = z.infer<typeof EncryptionInfo>;

export const SpecimenKind = z.enum(["patient_record", "referral_letter", "lab_result", "consent_form", "dataset", "other"]);

export const Specimen = z.object({
  id: z.string(),
  org_id: z.string(),
  filename: z.string(),
  content_type: z.string(),
  size_bytes: z.number().int(),
  pages: z.number().int(),
  sha256: z.string(),
  bucket: z.string(),
  object_key: z.string(),
  kind: SpecimenKind,
  uploaded_by: z.string(),
  uploaded_at: iso,
  classification_status: ClassificationStatus,
  encryption: EncryptionInfo,
  owner_id: z.string(),
  provenance: Provenance,
});
export type Specimen = z.infer<typeof Specimen>;

export const JobStatus = z.enum(["pending", "running", "complete", "failed", "cancelled"]);
export type JobStatus = z.infer<typeof JobStatus>;

export const ClassificationJob = z.object({
  id: z.string(),
  org_id: z.string(),
  provider_job_id: z.string().nullable(),
  name: z.string(),
  status: JobStatus,
  specimen_ids: z.array(z.string()),
  custom_identifier_ids: z.array(z.string()),
  created_by: z.string(),
  created_at: iso,
  completed_at: iso.nullable(),
  objects_scanned: z.number().nullable(),
  objects_unsupported: z.number().nullable(),
  status_reason: z.string().nullable(),
  provenance: Provenance,
});
export type ClassificationJob = z.infer<typeof ClassificationJob>;

export const PageOccurrence = z.object({ page_number: z.number().int(), line_start: z.number().nullable(), line_end: z.number().nullable() });
export const DetectionCategory = z.enum(["PERSONAL_INFORMATION", "MEDICAL", "FINANCIAL", "CREDENTIALS", "CUSTOM"]);
export const Detection = z.object({
  type: z.string(),
  category: DetectionCategory,
  count: z.number().int(),
  occurrences: z.array(PageOccurrence),
});
export type Detection = z.infer<typeof Detection>;

export const FindingProvider = z.enum(["macie", "guardduty", "security_hub"]);
export type FindingProvider = z.infer<typeof FindingProvider>;
export const Severity = z.enum(["informational", "low", "medium", "high", "critical"]);
export type Severity = z.infer<typeof Severity>;
export const TriagePriority = z.enum(["p1", "p2", "p3", "p4", "untriaged"]);
export type TriagePriority = z.infer<typeof TriagePriority>;
export const WorkflowStatus = z.enum(["new", "notified", "suppressed", "resolved"]);
export type WorkflowStatus = z.infer<typeof WorkflowStatus>;

export const ResourceRef = z.object({ type: z.string(), identifier: z.string(), region: z.string() });

export const SecurityFinding = z.object({
  id: z.string(),
  org_id: z.string(),
  provider: FindingProvider,
  provider_finding_id: z.string(),
  type: z.string(),
  title: z.string(),
  description: z.string(),
  provider_severity: Severity,
  triage_priority: TriagePriority,
  workflow_status: WorkflowStatus,
  resource: ResourceRef,
  specimen_id: z.string().nullable(),
  job_id: z.string().nullable(),
  investigation_id: z.string().nullable(),
  detections: z.array(Detection),
  first_observed_at: iso,
  last_observed_at: iso,
  recommended_steps: z.array(z.string()),
  provenance: Provenance,
});
export type SecurityFinding = z.infer<typeof SecurityFinding>;

export const CustomIdentifier = z.object({
  id: z.string(),
  org_id: z.string(),
  name: z.string(),
  regex: z.string(),
  keywords: z.array(z.string()),
  maximum_match_distance: z.number().int(),
  description: z.string(),
  provider_identifier_id: z.string().nullable(),
  provenance: Provenance,
});
export type CustomIdentifier = z.infer<typeof CustomIdentifier>;

export const InvestigationState = z.enum(["open", "triage", "in_review", "contained", "closed"]);
export type InvestigationState = z.infer<typeof InvestigationState>;

export const Investigation = z.object({
  id: z.string(),
  org_id: z.string(),
  title: z.string(),
  specimen_id: z.string().nullable(),
  finding_ids: z.array(z.string()),
  finding_source: z.string(),
  priority: TriagePriority,
  owner_id: z.string(),
  state: InvestigationState,
  created_at: iso,
  last_activity_at: iso,
  scenario: z.string().nullable(),
  provenance: Provenance,
});
export type Investigation = z.infer<typeof Investigation>;

export const EvidenceKind = z.enum(["finding", "event", "authorisation_decision", "configuration", "specimen", "ai_analysis", "fhir_resource"]);
export const EvidenceReference = z.object({
  id: z.string(),
  org_id: z.string(),
  case_id: z.string(),
  kind: EvidenceKind,
  target_id: z.string(),
  label: z.string(),
  summary: z.string(),
  provenance: Provenance,
});
export type EvidenceReference = z.infer<typeof EvidenceReference>;

export const EventSource = z.enum(["application", "macie", "eventbridge", "cloudtrail", "guardduty", "security_hub", "bedrock", "reviewer", "step_functions"]);
export type EventSource = z.infer<typeof EventSource>;

export const SecurityEvent = z.object({
  id: z.string(),
  org_id: z.string(),
  case_id: z.string().nullable(),
  correlation_id: z.string(),
  type: z.string(),
  source: EventSource,
  occurred_at: iso,
  ingested_at: iso.nullable(),
  summary: z.string(),
  actor: z.string().nullable(),
  resource: z.string().nullable(),
  evidence_ids: z.array(z.string()),
  provenance: Provenance,
});
export type SecurityEvent = z.infer<typeof SecurityEvent>;

export const Annotation = z.object({
  id: z.string(),
  specimen_id: z.string(),
  detection_type: z.string(),
  label: z.string(),
  page: z.number().int(),
  basis: z.enum(["macie_page_level", "demo_fixture_coordinates"]),
  x: z.number().nullable(),
  y: z.number().nullable(),
  w: z.number().nullable(),
  h: z.number().nullable(),
  masked_preview: z.string(),
});
export type Annotation = z.infer<typeof Annotation>;

export const PreviewLine = z.object({
  y: z.number(),
  x: z.number(),
  text: z.string(),
  kind: z.enum(["heading", "title", "notice", "label", "body"]),
});
export type PreviewLine = z.infer<typeof PreviewLine>;

export const GrantStatus = z.enum(["active", "withdrawn", "expired"]);
export const ReferralAccessGrant = z.object({
  id: z.string(),
  org_id: z.string(),
  specimen_id: z.string(),
  grantor_id: z.string(),
  grantee_id: z.string(),
  purpose: z.string(),
  permissions: z.array(z.literal("read")),
  valid_from: iso,
  valid_until: iso,
  status: GrantStatus,
  withdrawn_at: iso.nullable(),
  withdrawn_by: z.string().nullable(),
  provenance: Provenance,
});
export type ReferralAccessGrant = z.infer<typeof ReferralAccessGrant>;

export const ConsentRecord = z.object({
  id: z.string(),
  org_id: z.string(),
  specimen_id: z.string(),
  subject_ref: z.string(),
  scope: z.string(),
  recorded_at: iso,
  withdrawn_at: iso.nullable(),
  provenance: Provenance,
});
export type ConsentRecord = z.infer<typeof ConsentRecord>;

export const Decision = z.enum(["allow", "deny"]);
export const AuthorisationDecision = z.object({
  id: z.string(),
  org_id: z.string(),
  principal_id: z.string(),
  action: z.string(),
  resource_id: z.string(),
  decision: Decision,
  reasons: z.array(z.string()),
  grant_id: z.string().nullable(),
  evaluated_at: iso,
  correlation_id: z.string(),
  engine: z.enum(["local_policy", "verified_permissions"]),
  provenance: Provenance,
});
export type AuthorisationDecision = z.infer<typeof AuthorisationDecision>;

export const ReviewDecision = z.object({
  id: z.string(),
  org_id: z.string(),
  case_id: z.string(),
  reviewer_id: z.string(),
  decision: z.enum(["note", "approve", "reject", "request_changes"]),
  note: z.string(),
  target_id: z.string().nullable(),
  created_at: iso,
});
export type ReviewDecision = z.infer<typeof ReviewDecision>;

export const AuditEvent = z.object({
  id: z.string(),
  org_id: z.string(),
  timestamp: iso,
  actor: z.string(),
  resource: z.string(),
  action: z.string(),
  result: z.enum(["success", "denied", "failure"]),
  source: EventSource,
  case_id: z.string().nullable(),
  correlation_id: z.string(),
  /** Safe metadata only (never prompts, raw values or document content). */
  metadata: z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()])).optional(),
});
export type AuditEvent = z.infer<typeof AuditEvent>;
