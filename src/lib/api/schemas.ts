import { z } from "zod";

/** Zod schemas mirroring the backend's Zod contracts. Responses are validated at the edge. */

export const Provenance = z.enum(["live_aws", "aws_sample", "synthetic_fixture", "application"]);
export type Provenance = z.infer<typeof Provenance>;

export const Severity = z.enum(["informational", "low", "medium", "high", "critical"]);
export type Severity = z.infer<typeof Severity>;

export const Role = z.enum([
  "security_admin",
  "security_analyst",
  "clinic_admin",
  "referring_clinician",
  "specialist",
]);
export type Role = z.infer<typeof Role>;

export const Me = z.object({
  id: z.string(),
  org_id: z.string(),
  display_name: z.string(),
  roles: z.array(Role),
  mfa: z.boolean(),
  auth_method: z.string(),
});
export type Me = z.infer<typeof Me>;

export const Integration = z.object({
  key: z.string(),
  name: z.string(),
  status: z.enum(["connected", "not_configured", "synthetic_fixture", "error"]),
  detail: z.string(),
});
export type Integration = z.infer<typeof Integration>;

export const EnvironmentStatus = z.object({
  organisation: z.string(),
  environment: z.string(),
  region: z.string(),
  data_mode: z.enum(["synthetic", "aws"]),
  auth_mode: z.enum(["demo", "cognito"]),
  synthetic: z.boolean(),
  data_freshness: z.string().nullable(),
  integrations: z.array(Integration),
});
export type EnvironmentStatus = z.infer<typeof EnvironmentStatus>;

export const ClassificationStatus = z.enum([
  "not_scanned",
  "pending",
  "running",
  "classified",
  "no_findings",
  "unsupported",
  "failed",
]);
export type ClassificationStatus = z.infer<typeof ClassificationStatus>;

export const EncryptionInfo = z.object({
  algorithm: z.enum(["aws:kms", "AES256", "unknown"]),
  kms_key_ref: z.string().nullable(),
  bucket_key_enabled: z.boolean().nullable(),
  verified: z.boolean(),
  provenance: Provenance,
});

export const Specimen = z.object({
  id: z.string(),
  org_id: z.string(),
  filename: z.string(),
  content_type: z.string(),
  size_bytes: z.number(),
  pages: z.number(),
  sha256: z.string(),
  bucket: z.string(),
  object_key: z.string(),
  kind: z.string(),
  uploaded_by: z.string(),
  uploaded_at: z.string(),
  classification_status: ClassificationStatus,
  encryption: EncryptionInfo,
  owner_id: z.string(),
  provenance: Provenance,
});
export type Specimen = z.infer<typeof Specimen>;

export const SpecimenSummary = z.object({
  specimen: Specimen,
  finding_count: z.number().nullable(),
  highest_severity: Severity.nullable(),
  investigation_id: z.string().nullable(),
});
export type SpecimenSummary = z.infer<typeof SpecimenSummary>;

export const PageOccurrence = z.object({
  page_number: z.number(),
  line_start: z.number().nullable(),
  line_end: z.number().nullable(),
});

export const Detection = z.object({
  type: z.string(),
  category: z.string(),
  count: z.number(),
  occurrences: z.array(PageOccurrence),
});
export type Detection = z.infer<typeof Detection>;

export const FindingProvider = z.enum(["macie", "guardduty", "security_hub"]);
export type FindingProvider = z.infer<typeof FindingProvider>;

export const SecurityFinding = z.object({
  id: z.string(),
  org_id: z.string(),
  provider: FindingProvider,
  provider_finding_id: z.string(),
  type: z.string(),
  title: z.string(),
  description: z.string(),
  provider_severity: Severity,
  triage_priority: z.enum(["p1", "p2", "p3", "p4", "untriaged"]),
  workflow_status: z.enum(["new", "notified", "suppressed", "resolved"]),
  resource: z.object({ type: z.string(), identifier: z.string(), region: z.string() }),
  specimen_id: z.string().nullable(),
  job_id: z.string().nullable(),
  investigation_id: z.string().nullable(),
  detections: z.array(Detection),
  first_observed_at: z.string(),
  last_observed_at: z.string(),
  recommended_steps: z.array(z.string()),
  provenance: Provenance,
});
export type SecurityFinding = z.infer<typeof SecurityFinding>;

export const InvestigationState = z.enum(["open", "triage", "in_review", "contained", "closed"]);
export type InvestigationState = z.infer<typeof InvestigationState>;

export const Investigation = z.object({
  id: z.string(),
  org_id: z.string(),
  title: z.string(),
  specimen_id: z.string().nullable(),
  finding_ids: z.array(z.string()),
  finding_source: z.string(),
  priority: z.enum(["p1", "p2", "p3", "p4", "untriaged"]),
  owner_id: z.string(),
  state: InvestigationState,
  created_at: z.string(),
  last_activity_at: z.string(),
  scenario: z.string().nullable(),
  provenance: Provenance,
});
export type Investigation = z.infer<typeof Investigation>;

export const EvidenceReference = z.object({
  id: z.string(),
  org_id: z.string(),
  case_id: z.string(),
  kind: z.string(),
  target_id: z.string(),
  label: z.string(),
  summary: z.string(),
  provenance: Provenance,
});
export type EvidenceReference = z.infer<typeof EvidenceReference>;

export const SecurityEvent = z.object({
  id: z.string(),
  org_id: z.string(),
  case_id: z.string().nullable(),
  correlation_id: z.string(),
  type: z.string(),
  source: z.string(),
  occurred_at: z.string(),
  ingested_at: z.string().nullable(),
  summary: z.string(),
  actor: z.string().nullable(),
  resource: z.string().nullable(),
  evidence_ids: z.array(z.string()),
  provenance: Provenance,
});
export type SecurityEvent = z.infer<typeof SecurityEvent>;

export const InvestigationDetail = z.object({
  investigation: Investigation,
  specimen: Specimen.nullable(),
  findings: z.array(SecurityFinding),
  evidence: z.array(EvidenceReference),
  owner_name: z.string(),
});
export type InvestigationDetail = z.infer<typeof InvestigationDetail>;

export const Timeline = z.object({
  case_id: z.string(),
  events: z.array(SecurityEvent),
  ordering: z.string(),
  out_of_order_ingestion: z.array(z.string()),
});
export type Timeline = z.infer<typeof Timeline>;

export const Annotation = z.object({
  id: z.string(),
  specimen_id: z.string(),
  detection_type: z.string(),
  label: z.string(),
  page: z.number(),
  basis: z.enum(["macie_page_level", "demo_fixture_coordinates"]),
  x: z.number().nullable(),
  y: z.number().nullable(),
  w: z.number().nullable(),
  h: z.number().nullable(),
  masked_preview: z.string(),
});
export type Annotation = z.infer<typeof Annotation>;

export function pageOf<T extends z.ZodType>(item: T) {
  return z.object({ items: z.array(item), next_cursor: z.string().nullable(), total: z.number() });
}

export const ApiErrorBody = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    correlation_id: z.string(),
    details: z.array(z.object({ field: z.string(), issue: z.string() })).optional(),
  }),
});

export const InvestigationSummary = z.object({
  investigation: Investigation,
  owner_name: z.string(),
  specimen_filename: z.string().nullable(),
});
export type InvestigationSummary = z.infer<typeof InvestigationSummary>;

export const GraphNodeKind = z.enum([
  "s3_bucket",
  "s3_object",
  "macie_finding",
  "guardduty_finding",
  "securityhub_finding",
  "investigation",
  "principal",
  "authorisation_decision",
  "referral_grant",
  "kms_key",
]);
export type GraphNodeKind = z.infer<typeof GraphNodeKind>;

export const GraphNode = z.object({
  id: z.string(),
  kind: GraphNodeKind,
  label: z.string(),
  detail: z.string(),
  provenance: Provenance,
  href: z.string().nullable(),
});
export type GraphNode = z.infer<typeof GraphNode>;

export const GraphEdge = z.object({
  id: z.string(),
  source: z.string(),
  target: z.string(),
  meaning: z.string(),
  basis: z.enum(["recorded", "inferred"]),
});
export type GraphEdge = z.infer<typeof GraphEdge>;

export const Graph = z.object({ nodes: z.array(GraphNode), edges: z.array(GraphEdge), notes: z.array(z.string()) });
export type Graph = z.infer<typeof Graph>;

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
  created_at: z.string(),
  completed_at: z.string().nullable(),
  objects_scanned: z.number().nullable(),
  objects_unsupported: z.number().nullable(),
  status_reason: z.string().nullable(),
  provenance: Provenance,
});
export type ClassificationJob = z.infer<typeof ClassificationJob>;

export const JobRefresh = z.object({
  job: ClassificationJob,
  findings_created: z.number(),
  findings_duplicate: z.number(),
  invalid_findings: z.number(),
});

export const CustomIdentifier = z.object({
  id: z.string(),
  org_id: z.string(),
  name: z.string(),
  regex: z.string(),
  keywords: z.array(z.string()),
  maximum_match_distance: z.number(),
  description: z.string(),
  provider_identifier_id: z.string().nullable(),
  provenance: Provenance,
});
export type CustomIdentifier = z.infer<typeof CustomIdentifier>;

export const IdentifierTestResult = z.object({
  identifier_id: z.string(),
  engine: z.enum(["amazon_macie", "local_regex_preview"]),
  match_count: z.number(),
  keyword_present: z.boolean(),
  matches_masked: z.array(z.string()),
  note: z.string(),
});
export type IdentifierTestResult = z.infer<typeof IdentifierTestResult>;

export const UploadPolicy = z.object({ extensions: z.array(z.string()), max_bytes: z.number(), note: z.string() });
export type UploadPolicy = z.infer<typeof UploadPolicy>;

export const UploadAuthorisation = z.object({
  upload_id: z.string(),
  specimen_id: z.string(),
  method: z.enum(["POST", "PUT"]),
  url: z.string().url(),
  fields: z.record(z.string(), z.string()),
  expires_at: z.string(),
  mode: z.enum(["s3_presigned_post", "local_intake"]),
  max_bytes: z.number(),
});
export type UploadAuthorisation = z.infer<typeof UploadAuthorisation>;

export const PreviewLine = z.object({
  y: z.number(),
  x: z.number(),
  text: z.string(),
  kind: z.enum(["heading", "title", "notice", "label", "body"]),
});
export type PreviewLine = z.infer<typeof PreviewLine>;

export const DocumentPreview = z.object({
  specimen_id: z.string(),
  available: z.boolean(),
  pages: z.number(),
  lines: z.array(PreviewLine),
  note: z.string(),
});
export type DocumentPreview = z.infer<typeof DocumentPreview>;

export const ReferralAccessGrant = z.object({
  id: z.string(),
  org_id: z.string(),
  specimen_id: z.string(),
  grantor_id: z.string(),
  grantee_id: z.string(),
  purpose: z.string(),
  permissions: z.array(z.string()),
  valid_from: z.string(),
  valid_until: z.string(),
  status: z.enum(["active", "withdrawn", "expired"]),
  withdrawn_at: z.string().nullable(),
  withdrawn_by: z.string().nullable(),
  provenance: Provenance,
});
export type ReferralAccessGrant = z.infer<typeof ReferralAccessGrant>;

export const AuthorisationDecision = z.object({
  id: z.string(),
  org_id: z.string(),
  principal_id: z.string(),
  action: z.string(),
  resource_id: z.string(),
  decision: z.enum(["allow", "deny"]),
  reasons: z.array(z.string()),
  grant_id: z.string().nullable(),
  evaluated_at: z.string(),
  correlation_id: z.string(),
  engine: z.string(),
  provenance: Provenance,
});
export type AuthorisationDecision = z.infer<typeof AuthorisationDecision>;

export const ConsentRecord = z.object({
  id: z.string(),
  org_id: z.string(),
  specimen_id: z.string(),
  subject_ref: z.string(),
  scope: z.string(),
  recorded_at: z.string(),
  withdrawn_at: z.string().nullable(),
  provenance: Provenance,
});
export type ConsentRecord = z.infer<typeof ConsentRecord>;

export const PostureCheck = z.object({
  key: z.string(),
  label: z.string(),
  status: z.enum(["passed", "failed", "not_evaluated", "error"]),
  detail: z.string(),
});
export type PostureCheck = z.infer<typeof PostureCheck>;

export const AccessEvidence = z.object({
  specimen_id: z.string().nullable(),
  owner_id: z.string().nullable(),
  grants: z.array(ReferralAccessGrant),
  decisions: z.array(AuthorisationDecision),
  application_policy: z.array(z.object({ action: z.string(), roles: z.array(z.string()), conditions: z.string() })),
  iam: z.object({ status: z.enum(["verified", "not_evaluated"]), detail: z.string() }),
  public_access: z.enum(["not_public_verified", "not_evaluated"]),
  note: z.string(),
});
export type AccessEvidence = z.infer<typeof AccessEvidence>;

export const EncryptionEvidence = z.object({
  specimen_id: z.string().nullable(),
  object_encryption: EncryptionInfo.nullable(),
  bucket_checks: z.array(PostureCheck),
  verified: z.boolean(),
  note: z.string(),
});
export type EncryptionEvidence = z.infer<typeof EncryptionEvidence>;

export const ConsentEvidence = z.object({
  consents: z.array(ConsentRecord),
  grants: z.array(ReferralAccessGrant),
  decisions: z.array(AuthorisationDecision),
  note: z.string(),
});
export type ConsentEvidence = z.infer<typeof ConsentEvidence>;

export const ReviewDecision = z.object({
  id: z.string(),
  org_id: z.string(),
  case_id: z.string(),
  reviewer_id: z.string(),
  decision: z.enum(["note", "approve", "reject", "request_changes"]),
  note: z.string(),
  target_id: z.string().nullable(),
  created_at: z.string(),
});
export type ReviewDecision = z.infer<typeof ReviewDecision>;

export const ThreatDetail = z.object({
  finding: SecurityFinding,
  related_events: z.array(SecurityEvent),
  related_findings: z.array(SecurityFinding),
});
export type ThreatDetail = z.infer<typeof ThreatDetail>;

export const Posture = z.object({ checks: z.array(PostureCheck), note: z.string() });
export const SampleResult = z.object({ detector_id: z.string(), finding_types: z.array(z.string()), note: z.string() });

export const AIResponse = z.object({
  outcome: z.enum(["grounded", "insufficient_evidence"]),
  incident_summary: z.string(),
  verified_observations: z.array(z.object({ statement: z.string(), evidence_ids: z.array(z.string()) })),
  potential_risks: z.array(z.string()),
  unknowns: z.array(z.string()),
  recommended_actions: z.array(z.object({ action: z.string(), requires_human_approval: z.boolean() })),
  supporting_evidence_ids: z.array(z.string()),
  human_review_required: z.boolean(),
});
export type AIResponse = z.infer<typeof AIResponse>;

export const AnalysisRecord = z.object({
  id: z.string(),
  case_id: z.string(),
  question_redacted: z.string(),
  engine: z.string(),
  status: z.enum(["completed", "insufficient_evidence", "blocked_by_guardrail", "failed_validation", "unavailable"]),
  response: AIResponse.nullable(),
  evidence_ids: z.array(z.string()),
  tools: z.array(z.object({ name: z.string(), allowed: z.boolean(), reason: z.string() })),
  validation: z.object({ ok: z.boolean(), errors: z.array(z.string()), redactions: z.number(), blocked_claims: z.array(z.string()) }).nullable(),
  safeguards: z.object({
    redactions: z.record(z.string(), z.number()),
    injection_signals: z.array(z.string()),
    withheld_evidence: z.number(),
    guardrail_action: z.string().nullable(),
    system_prompt_sha256: z.string(),
  }),
  input_tokens: z.number().nullable(),
  output_tokens: z.number().nullable(),
  created_at: z.string(),
  created_by: z.string(),
  human_review: z.object({ status: z.enum(["pending", "approved", "rejected"]), reviewer_id: z.string().nullable(), note: z.string().nullable(), at: z.string().nullable() }),
  provenance: Provenance,
});
export type AnalysisRecord = z.infer<typeof AnalysisRecord>;

export const EvidenceItem = z.object({ id: z.string(), kind: z.string(), summary: z.string(), provenance: z.string() });
export const ContextPreview = z.object({
  case_id: z.string(),
  items: z.array(EvidenceItem),
  withheld: z.number(),
  redactions: z.record(z.string(), z.number()),
  injection_signals: z.array(z.string()),
  question_redacted: z.string(),
  question_injection_signals: z.array(z.string()),
  system_prompt_sha256: z.string(),
});
export type ContextPreview = z.infer<typeof ContextPreview>;

export const ToolsInfo = z.object({
  read_only_tools: z.array(z.object({ name: z.string(), description: z.string(), permission: z.string() })),
  human_approval_only: z.array(z.string()),
  model: z.string(),
  model_live: z.boolean(),
  guardrail_configured: z.boolean(),
  system_prompt_sha256: z.string(),
});
export type ToolsInfo = z.infer<typeof ToolsInfo>;

export const LabTestStatus = z.enum(["passed", "failed", "not_run", "blocked"]);
export type LabTestStatus = z.infer<typeof LabTestStatus>;
export const LabResult = z.object({
  id: z.string(),
  name: z.string(),
  category: z.string(),
  status: LabTestStatus,
  engine: z.string(),
  started_at: z.string(),
  duration_ms: z.number(),
  assertions: z.array(z.object({ description: z.string(), passed: z.boolean(), detail: z.string() })),
  evidence: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])),
  reason: z.string().optional(),
});
export type LabResult = z.infer<typeof LabResult>;
export const LabRun = z.object({
  id: z.string(),
  engine: z.enum(["adversarial_double", "bedrock"]),
  started_at: z.string(),
  finished_at: z.string(),
  triggered_by: z.string(),
  results: z.array(LabResult),
  summary: z.object({ passed: z.number(), failed: z.number(), not_run: z.number(), blocked: z.number() }),
});
export type LabRun = z.infer<typeof LabRun>;
export const LabCatalogue = z.object({ tests: z.array(z.object({ id: z.string(), name: z.string(), category: z.string() })), bedrock_available: z.boolean() });

export const AuditEvent = z.object({
  id: z.string(),
  org_id: z.string(),
  timestamp: z.string(),
  actor: z.string(),
  resource: z.string(),
  action: z.string(),
  result: z.enum(["success", "denied", "failure"]),
  source: z.string(),
  case_id: z.string().nullable(),
  correlation_id: z.string(),
  metadata: z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()])).optional(),
});
export type AuditEvent = z.infer<typeof AuditEvent>;
export const AuditPage = z.object({ items: z.array(AuditEvent), next_cursor: z.string().nullable(), total: z.number(), protection: z.string() });

export const FhirResource = z.looseObject({ resourceType: z.string(), id: z.string() });
export type FhirResource = z.infer<typeof FhirResource>;
export const FhirValidation = z.object({ resourceType: z.string(), id: z.string(), valid: z.boolean(), errors: z.array(z.string()) });

export const ReferralSummary = z.object({
  id: z.string(),
  specimen_id: z.string(),
  case_id: z.string().nullable(),
  patient_id: z.string(),
  requester_id: z.string(),
  performer_id: z.string(),
  created_at: z.string(),
  provenance: z.string(),
  grants: z.array(ReferralAccessGrant),
});
export type ReferralSummary = z.infer<typeof ReferralSummary>;

export const ReferralDetail = z.object({
  referral: z.looseObject({
    id: z.string(),
    case_id: z.string().nullable(),
    requester_id: z.string(),
    performer_id: z.string(),
    provenance: z.string(),
    resources: z.object({
      organization: FhirResource,
      requester: FhirResource,
      performer: FhirResource,
      patient: FhirResource,
      service_request: FhirResource,
      document_reference: FhirResource,
      consents: z.array(FhirResource),
    }),
  }),
  validation: z.array(FhirValidation),
  grants: z.array(ReferralAccessGrant),
  decisions: z.array(AuthorisationDecision),
  events: z.array(SecurityEvent),
  limitations: z.array(z.string()),
});
export type ReferralDetail = z.infer<typeof ReferralDetail>;

export const AppMapping = z.object({
  disclaimer: z.string(),
  principles: z.array(z.object({
    principle: z.string(),
    controls: z.array(z.string()),
    evidence: z.array(z.string()),
    coverage: z.string(),
    limitations: z.array(z.string()),
    review: z.string(),
  })),
});
export type AppMapping = z.infer<typeof AppMapping>;

export const ReportOut = z.object({ report: z.looseObject({ title: z.string() }), markdown: z.string() });
