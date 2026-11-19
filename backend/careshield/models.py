"""Typed domain models for CareShield AI.

Every resource carries an ``org_id`` for explicit scoping and a ``provenance``
label so that synthetic fixtures can never be presented as live AWS evidence.
"""

from __future__ import annotations

from datetime import datetime
from enum import StrEnum
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


class Model(BaseModel):
    model_config = ConfigDict(frozen=False, extra="forbid", populate_by_name=True)


class Provenance(StrEnum):
    LIVE_AWS = "live_aws"
    AWS_SAMPLE = "aws_sample"
    SYNTHETIC_FIXTURE = "synthetic_fixture"
    APPLICATION = "application"  # derived by CareShield itself at runtime


class Role(StrEnum):
    SECURITY_ADMIN = "security_admin"
    SECURITY_ANALYST = "security_analyst"
    CLINIC_ADMIN = "clinic_admin"
    REFERRING_CLINICIAN = "referring_clinician"
    SPECIALIST = "specialist"


class Organisation(Model):
    id: str
    name: str
    synthetic: bool = True


class User(Model):
    id: str
    org_id: str
    display_name: str
    email: str
    roles: list[Role]
    mfa_enrolled: bool = False


# --------------------------------------------------------------------------- documents


class ClassificationStatus(StrEnum):
    NOT_SCANNED = "not_scanned"
    PENDING = "pending"
    RUNNING = "running"
    CLASSIFIED = "classified"
    NO_FINDINGS = "no_findings"
    UNSUPPORTED = "unsupported"
    FAILED = "failed"


class EncryptionInfo(Model):
    algorithm: Literal["aws:kms", "AES256", "unknown"]
    kms_key_ref: str | None = None  # key ARN/alias reference only — never key material
    bucket_key_enabled: bool | None = None
    verified: bool = False  # True only when read from a live HeadObject/GetBucketEncryption
    provenance: Provenance


class Specimen(Model):
    id: str
    org_id: str
    filename: str
    content_type: str
    size_bytes: int
    pages: int
    sha256: str
    bucket: str
    object_key: str
    kind: Literal["patient_record", "referral_letter", "lab_result", "consent_form", "dataset", "other"]
    uploaded_by: str
    uploaded_at: datetime
    classification_status: ClassificationStatus
    encryption: EncryptionInfo
    owner_id: str
    provenance: Provenance


class DocumentVersion(Model):
    specimen_id: str
    version_id: str
    created_at: datetime
    sha256: str


# --------------------------------------------------------------------------- discovery


class JobStatus(StrEnum):
    PENDING = "pending"
    RUNNING = "running"
    COMPLETE = "complete"
    FAILED = "failed"
    CANCELLED = "cancelled"


class ClassificationJob(Model):
    id: str
    org_id: str
    provider_job_id: str | None
    name: str
    status: JobStatus
    specimen_ids: list[str]
    custom_identifier_ids: list[str] = Field(default_factory=list)
    created_by: str
    created_at: datetime
    completed_at: datetime | None = None
    objects_scanned: int | None = None
    objects_unsupported: int | None = None
    status_reason: str | None = None
    provenance: Provenance


class PageOccurrence(Model):
    """Location as reported by the provider (e.g. Macie ``occurrences.pages``)."""

    page_number: int
    line_start: int | None = None
    line_end: int | None = None


class Detection(Model):
    type: str  # e.g. NAME, DATE_OF_BIRTH, CUSTOM:CSMED_IDENTIFIER
    category: Literal["PERSONAL_INFORMATION", "MEDICAL", "FINANCIAL", "CREDENTIALS", "CUSTOM"]
    count: int
    occurrences: list[PageOccurrence] = Field(default_factory=list)


class FindingProvider(StrEnum):
    MACIE = "macie"
    GUARDDUTY = "guardduty"
    SECURITY_HUB = "security_hub"


class Severity(StrEnum):
    INFORMATIONAL = "informational"
    LOW = "low"
    MEDIUM = "medium"
    HIGH = "high"
    CRITICAL = "critical"


class TriagePriority(StrEnum):
    P1 = "p1"
    P2 = "p2"
    P3 = "p3"
    P4 = "p4"
    UNTRIAGED = "untriaged"


class WorkflowStatus(StrEnum):
    NEW = "new"
    NOTIFIED = "notified"
    SUPPRESSED = "suppressed"
    RESOLVED = "resolved"


class ResourceRef(Model):
    type: str  # e.g. AWS::S3::Object, AWS::IAM::Role
    identifier: str
    region: str = "ap-southeast-2"


class SecurityFinding(Model):
    id: str
    org_id: str
    provider: FindingProvider
    provider_finding_id: str
    type: str
    title: str
    description: str
    provider_severity: Severity  # as reported — never overwritten by local triage
    triage_priority: TriagePriority = TriagePriority.UNTRIAGED
    workflow_status: WorkflowStatus = WorkflowStatus.NEW
    resource: ResourceRef
    specimen_id: str | None = None
    job_id: str | None = None
    investigation_id: str | None = None
    detections: list[Detection] = Field(default_factory=list)
    first_observed_at: datetime
    last_observed_at: datetime
    recommended_steps: list[str] = Field(default_factory=list)
    provenance: Provenance


class CustomIdentifier(Model):
    id: str
    org_id: str
    name: str
    regex: str
    keywords: list[str]
    maximum_match_distance: int = 50
    description: str
    provider_identifier_id: str | None = None
    provenance: Provenance


# --------------------------------------------------------------------------- investigations


class InvestigationState(StrEnum):
    OPEN = "open"
    TRIAGE = "triage"
    IN_REVIEW = "in_review"
    CONTAINED = "contained"
    CLOSED = "closed"


class Investigation(Model):
    id: str
    org_id: str
    title: str
    specimen_id: str | None
    finding_ids: list[str]
    finding_source: FindingProvider | Literal["application"]
    priority: TriagePriority
    owner_id: str
    state: InvestigationState
    created_at: datetime
    last_activity_at: datetime
    scenario: str | None = None
    provenance: Provenance


class EvidenceKind(StrEnum):
    FINDING = "finding"
    EVENT = "event"
    AUTHORISATION = "authorisation_decision"
    CONFIGURATION = "configuration"
    SPECIMEN = "specimen"
    AI_ANALYSIS = "ai_analysis"


class EvidenceReference(Model):
    id: str  # stable, citeable identifier (e.g. EV-...)
    org_id: str
    case_id: str
    kind: EvidenceKind
    target_id: str
    label: str
    summary: str
    provenance: Provenance


class EventSource(StrEnum):
    APPLICATION = "application"
    MACIE = "macie"
    EVENTBRIDGE = "eventbridge"
    CLOUDTRAIL = "cloudtrail"
    GUARDDUTY = "guardduty"
    SECURITY_HUB = "security_hub"
    BEDROCK = "bedrock"
    REVIEWER = "reviewer"


class SecurityEvent(Model):
    id: str
    org_id: str
    case_id: str | None
    correlation_id: str
    type: str
    source: EventSource
    occurred_at: datetime  # source event time
    ingested_at: datetime | None = None  # when CareShield recorded it
    summary: str
    actor: str | None = None
    resource: str | None = None
    evidence_ids: list[str] = Field(default_factory=list)
    provenance: Provenance


class Annotation(Model):
    """A highlight in the document viewer.

    ``basis`` makes explicit whether a location is provider-derived (page-level
    from Macie occurrences) or a clearly labelled demonstration fixture.
    """

    id: str
    specimen_id: str
    detection_type: str
    label: str
    page: int
    basis: Literal["macie_page_level", "demo_fixture_coordinates"]
    # Normalised box (0..1) — only meaningful for demo_fixture_coordinates.
    x: float | None = None
    y: float | None = None
    w: float | None = None
    h: float | None = None
    masked_preview: str  # never the raw value


class PreviewLine(Model):
    """A line of a redacted document preview. Sensitive values are represented only by annotations."""

    y: float
    x: float
    text: str
    kind: Literal["heading", "title", "notice", "label", "body"]


# --------------------------------------------------------------------------- referral & authz


class GrantStatus(StrEnum):
    ACTIVE = "active"
    WITHDRAWN = "withdrawn"
    EXPIRED = "expired"


class ReferralAccessGrant(Model):
    id: str
    org_id: str
    specimen_id: str
    grantor_id: str
    grantee_id: str
    purpose: str
    permissions: list[Literal["read"]]
    valid_from: datetime
    valid_until: datetime
    status: GrantStatus
    withdrawn_at: datetime | None = None
    withdrawn_by: str | None = None
    provenance: Provenance


class ConsentRecord(Model):
    id: str
    org_id: str
    specimen_id: str
    subject_ref: str  # synthetic patient pseudonym only
    scope: str
    recorded_at: datetime
    withdrawn_at: datetime | None = None
    provenance: Provenance


class Decision(StrEnum):
    ALLOW = "allow"
    DENY = "deny"


class AuthorisationDecision(Model):
    id: str
    org_id: str
    principal_id: str
    action: str
    resource_id: str
    decision: Decision
    reasons: list[str]
    grant_id: str | None = None
    evaluated_at: datetime
    correlation_id: str
    engine: Literal["local_policy", "verified_permissions"] = "local_policy"
    provenance: Provenance = Provenance.APPLICATION


# --------------------------------------------------------------------------- AI & review


class AIAnalysis(Model):
    id: str
    org_id: str
    case_id: str
    question: str
    model_id: str | None
    status: Literal["completed", "insufficient_evidence", "blocked_by_guardrail", "unavailable", "failed"]
    response: dict[str, object] | None
    evidence_ids: list[str]
    input_tokens: int | None = None
    output_tokens: int | None = None
    guardrail_action: str | None = None
    created_at: datetime
    created_by: str
    human_review_required: bool = True
    provenance: Provenance


class ReviewDecision(Model):
    id: str
    org_id: str
    case_id: str
    reviewer_id: str
    decision: Literal["note", "approve", "reject", "request_changes"]
    note: str
    target_id: str | None = None
    created_at: datetime


class AuditEvent(Model):
    id: str
    org_id: str
    timestamp: datetime
    actor: str
    resource: str
    action: str
    result: Literal["success", "denied", "failure"]
    source: EventSource
    case_id: str | None = None
    correlation_id: str
