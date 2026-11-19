"""Deterministic synthetic fixtures for the demonstration environment.

Everything here is fictional and labelled ``Provenance.SYNTHETIC_FIXTURE``.
No raw sensitive values are stored: annotations carry masked previews only.
Identifiers use the synthetic ``CSMED-`` scheme so they cannot collide with
real Australian healthcare identifiers.
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

from .models import (
    Annotation,
    AuthorisationDecision,
    ClassificationJob,
    ClassificationStatus,
    ConsentRecord,
    CustomIdentifier,
    Decision,
    Detection,
    EncryptionInfo,
    EventSource,
    EvidenceKind,
    EvidenceReference,
    FindingProvider,
    GrantStatus,
    Investigation,
    InvestigationState,
    JobStatus,
    Organisation,
    PageOccurrence,
    PreviewLine,
    Provenance,
    ReferralAccessGrant,
    ResourceRef,
    ReviewDecision,
    Role,
    SecurityEvent,
    SecurityFinding,
    Severity,
    Specimen,
    TriagePriority,
    User,
    WorkflowStatus,
)

FX = Provenance.SYNTHETIC_FIXTURE
ORG = "org-riverside"
OTHER_ORG = "org-harbourview"
BUCKET = "careshield-demo-intake-synthetic"
KMS_REF = "alias/careshield-demo-data"
BASE = datetime(2026, 11, 17, 22, 0, 0, tzinfo=UTC)


def t(minutes: float) -> datetime:
    return BASE + timedelta(minutes=minutes)


ORGANISATIONS = [
    Organisation(id=ORG, name="Riverside Health Laboratory — Demonstration Environment"),
    Organisation(id=OTHER_ORG, name="Harbourview Clinic — Separate Synthetic Tenant"),
]

USERS = [
    User(
        id="u-secadmin",
        org_id=ORG,
        display_name="Avery Lin (synthetic)",
        email="avery.lin@riverside.example",
        roles=[Role.SECURITY_ADMIN],
        mfa_enrolled=True,
    ),
    User(
        id="u-analyst",
        org_id=ORG,
        display_name="Jordan Hale (synthetic)",
        email="jordan.hale@riverside.example",
        roles=[Role.SECURITY_ANALYST],
        mfa_enrolled=True,
    ),
    User(
        id="u-clinicadmin",
        org_id=ORG,
        display_name="Sam Okafor (synthetic)",
        email="sam.okafor@riverside.example",
        roles=[Role.CLINIC_ADMIN],
    ),
    User(
        id="u-gp",
        org_id=ORG,
        display_name="Dr Morgan Reyes (synthetic GP)",
        email="m.reyes@riverside.example",
        roles=[Role.REFERRING_CLINICIAN],
    ),
    User(
        id="u-specialist",
        org_id=ORG,
        display_name="Dr Riley Tanaka (synthetic specialist)",
        email="r.tanaka@riverside.example",
        roles=[Role.SPECIALIST],
    ),
    User(
        id="u-outsider",
        org_id=OTHER_ORG,
        display_name="Casey Doyle (other tenant)",
        email="casey.doyle@harbourview.example",
        roles=[Role.SECURITY_ANALYST],
    ),
]


def _enc() -> EncryptionInfo:
    return EncryptionInfo(
        algorithm="aws:kms", kms_key_ref=KMS_REF, bucket_key_enabled=True, verified=False, provenance=FX
    )


def _spec(
    sid: str,
    filename: str,
    kind: str,
    ctype: str,
    size: int,
    pages: int,
    owner: str,
    uploaded: float,
    status: ClassificationStatus,
) -> Specimen:
    return Specimen(
        id=sid,
        org_id=ORG,
        filename=filename,
        content_type=ctype,
        size_bytes=size,
        pages=pages,
        sha256=f"synthetic-{sid}",
        bucket=BUCKET,
        object_key=f"intake/{ORG}/{sid}/{filename}",
        kind=kind,
        uploaded_by=owner,
        uploaded_at=t(uploaded),
        classification_status=status,
        encryption=_enc(),
        owner_id=owner,
        provenance=FX,
    )


SPECIMENS = [
    _spec(
        "spc-patient-record",
        "Patient_Record.pdf",
        "patient_record",
        "application/pdf",
        184_320,
        2,
        "u-clinicadmin",
        -1440,
        ClassificationStatus.CLASSIFIED,
    ),
    _spec(
        "spc-referral-letter",
        "Referral_Letter.pdf",
        "referral_letter",
        "application/pdf",
        96_512,
        1,
        "u-gp",
        14.05,
        ClassificationStatus.CLASSIFIED,
    ),
    _spec(
        "spc-lab-result",
        "Lab_Result.pdf",
        "lab_result",
        "application/pdf",
        61_440,
        1,
        "u-clinicadmin",
        -720,
        ClassificationStatus.CLASSIFIED,
    ),
    _spec(
        "spc-consent-form",
        "Consent_Form.pdf",
        "consent_form",
        "application/pdf",
        48_128,
        1,
        "u-clinicadmin",
        -60,
        ClassificationStatus.NOT_SCANNED,
    ),
    _spec(
        "spc-scanned-image",
        "Scanned_Referral.png",
        "other",
        "image/png",
        512_000,
        1,
        "u-gp",
        -30,
        ClassificationStatus.UNSUPPORTED,
    ),
]

CUSTOM_IDENTIFIERS = [
    CustomIdentifier(
        id="cid-csmed",
        org_id=ORG,
        name="CSMED synthetic medical reference",
        regex=r"\bCSMED-\d{6}\b",
        keywords=["CSMED", "medical reference", "clinic ref"],
        maximum_match_distance=50,
        description="Synthetic CareShield medical reference (CSMED-######). Format check only — no checksum "
        "semantics; not a real Australian identifier.",
        provenance=FX,
    )
]

JOBS = [
    ClassificationJob(
        id="job-0007",
        org_id=ORG,
        provider_job_id=None,
        name="Targeted: Referral_Letter.pdf",
        status=JobStatus.COMPLETE,
        specimen_ids=["spc-referral-letter"],
        custom_identifier_ids=["cid-csmed"],
        created_by="u-analyst",
        created_at=t(15.17),
        completed_at=t(31.5),
        objects_scanned=1,
        objects_unsupported=0,
        provenance=FX,
    ),
    ClassificationJob(
        id="job-0006",
        org_id=ORG,
        provider_job_id=None,
        name="Targeted: intake batch 11-16",
        status=JobStatus.COMPLETE,
        specimen_ids=["spc-patient-record", "spc-lab-result", "spc-scanned-image"],
        custom_identifier_ids=["cid-csmed"],
        created_by="u-analyst",
        created_at=t(-700),
        completed_at=t(-672),
        objects_scanned=2,
        objects_unsupported=1,
        status_reason="1 object skipped: image/png is not a Macie-supported format (no OCR).",
        provenance=FX,
    ),
]

FINDINGS = [
    SecurityFinding(
        id="fnd-macie-0142",
        org_id=ORG,
        provider=FindingProvider.MACIE,
        provider_finding_id="synthetic-macie-7f3a9c0142",
        type="SensitiveData:S3Object/Multiple",
        title="Personal and custom identifiers detected in Referral_Letter.pdf",
        description="The S3 object contains personal information (name, date of birth) and the CSMED custom "
        "identifier.",
        provider_severity=Severity.HIGH,
        triage_priority=TriagePriority.P2,
        resource=ResourceRef(
            type="AWS::S3::Object", identifier=f"{BUCKET}/intake/{ORG}/spc-referral-letter/Referral_Letter.pdf"
        ),
        specimen_id="spc-referral-letter",
        job_id="job-0007",
        investigation_id="CS-2026-0142",
        detections=[
            Detection(
                type="NAME",
                category="PERSONAL_INFORMATION",
                count=2,
                occurrences=[
                    PageOccurrence(page_number=1, line_start=6, line_end=6),
                    PageOccurrence(page_number=1, line_start=21, line_end=21),
                ],
            ),
            Detection(
                type="DATE_OF_BIRTH",
                category="PERSONAL_INFORMATION",
                count=1,
                occurrences=[PageOccurrence(page_number=1, line_start=7, line_end=7)],
            ),
            Detection(
                type="CUSTOM:CSMED_IDENTIFIER",
                category="CUSTOM",
                count=1,
                occurrences=[PageOccurrence(page_number=1, line_start=8, line_end=8)],
            ),
        ],
        first_observed_at=t(31.4),
        last_observed_at=t(31.4),
        recommended_steps=[
            "Confirm the object is in the private intake prefix",
            "Review principals with read access to the object",
            "Confirm SSE-KMS key policy scope",
        ],
        provenance=FX,
    ),
    SecurityFinding(
        id="fnd-macie-0138",
        org_id=ORG,
        provider=FindingProvider.MACIE,
        provider_finding_id="synthetic-macie-2b81de0138",
        type="SensitiveData:S3Object/Personal",
        title="Personal information detected in Patient_Record.pdf",
        description="The S3 object contains names, dates of birth and addresses.",
        provider_severity=Severity.MEDIUM,
        triage_priority=TriagePriority.P3,
        resource=ResourceRef(
            type="AWS::S3::Object", identifier=f"{BUCKET}/intake/{ORG}/spc-patient-record/Patient_Record.pdf"
        ),
        specimen_id="spc-patient-record",
        job_id="job-0006",
        investigation_id="CS-2026-0138",
        detections=[
            Detection(
                type="NAME",
                category="PERSONAL_INFORMATION",
                count=3,
                occurrences=[
                    PageOccurrence(page_number=1, line_start=4, line_end=4),
                    PageOccurrence(page_number=2, line_start=3, line_end=3),
                ],
            ),
            Detection(
                type="DATE_OF_BIRTH",
                category="PERSONAL_INFORMATION",
                count=1,
                occurrences=[PageOccurrence(page_number=1, line_start=5, line_end=5)],
            ),
            Detection(
                type="ADDRESS",
                category="PERSONAL_INFORMATION",
                count=1,
                occurrences=[PageOccurrence(page_number=1, line_start=6, line_end=6)],
            ),
        ],
        first_observed_at=t(-675),
        last_observed_at=t(-675),
        provenance=FX,
    ),
    SecurityFinding(
        id="fnd-macie-0139",
        org_id=ORG,
        provider=FindingProvider.MACIE,
        provider_finding_id="synthetic-macie-90ac110139",
        type="SensitiveData:S3Object/CustomIdentifier",
        title="CSMED identifier detected in Lab_Result.pdf",
        description="The S3 object contains one CSMED custom identifier.",
        provider_severity=Severity.LOW,
        triage_priority=TriagePriority.P4,
        resource=ResourceRef(type="AWS::S3::Object", identifier=f"{BUCKET}/intake/{ORG}/spc-lab-result/Lab_Result.pdf"),
        specimen_id="spc-lab-result",
        job_id="job-0006",
        investigation_id=None,
        detections=[
            Detection(
                type="CUSTOM:CSMED_IDENTIFIER",
                category="CUSTOM",
                count=1,
                occurrences=[PageOccurrence(page_number=1, line_start=3, line_end=3)],
            )
        ],
        first_observed_at=t(-674),
        last_observed_at=t(-674),
        provenance=FX,
    ),
    SecurityFinding(
        id="fnd-gd-0145",
        org_id=ORG,
        provider=FindingProvider.GUARDDUTY,
        provider_finding_id="synthetic-gd-4c0e5a0145",
        type="Policy:S3/BucketBlockPublicAccessDisabled",
        title="[Fixture modelled on a GuardDuty sample] Block Public Access disabled on a bucket",
        description="Fixture modelled on GuardDuty's sample finding format. Not observed in any AWS account.",
        provider_severity=Severity.LOW,
        triage_priority=TriagePriority.P3,
        resource=ResourceRef(type="AWS::S3::Bucket", identifier="careshield-demo-public-test-synthetic"),
        investigation_id="CS-2026-0145",
        first_observed_at=t(-300),
        last_observed_at=t(-120),
        recommended_steps=[
            "Verify account-level and bucket-level Block Public Access",
            "Check CloudTrail for PutPublicAccessBlock / DeletePublicAccessBlock",
            "Confirm no sensitive objects reside in the bucket",
        ],
        provenance=FX,
    ),
    SecurityFinding(
        id="fnd-sh-0146",
        org_id=ORG,
        provider=FindingProvider.SECURITY_HUB,
        provider_finding_id="synthetic-sh-arn-control-s3.5",
        type="Software and Configuration Checks/S3.5",
        title="[Fixture] S3 buckets should require requests to use SSL",
        description="Fixture modelled on a Security Hub CSPM control finding.",
        provider_severity=Severity.MEDIUM,
        workflow_status=WorkflowStatus.NOTIFIED,
        resource=ResourceRef(type="AWS::S3::Bucket", identifier="careshield-demo-public-test-synthetic"),
        investigation_id="CS-2026-0145",
        first_observed_at=t(-290),
        last_observed_at=t(-110),
        recommended_steps=["Add an aws:SecureTransport deny statement to the bucket policy"],
        provenance=FX,
    ),
]

INVESTIGATIONS = [
    Investigation(
        id="CS-2026-0142",
        org_id=ORG,
        title="Consent & Secure Referral — sensitive referral letter",
        specimen_id="spc-referral-letter",
        finding_ids=["fnd-macie-0142"],
        finding_source=FindingProvider.MACIE,
        priority=TriagePriority.P2,
        owner_id="u-analyst",
        state=InvestigationState.IN_REVIEW,
        created_at=t(31.75),
        last_activity_at=t(48),
        scenario="consent_secure_referral",
        provenance=FX,
    ),
    Investigation(
        id="CS-2026-0138",
        org_id=ORG,
        title="Patient record classified with personal information",
        specimen_id="spc-patient-record",
        finding_ids=["fnd-macie-0138"],
        finding_source=FindingProvider.MACIE,
        priority=TriagePriority.P3,
        owner_id="u-analyst",
        state=InvestigationState.TRIAGE,
        created_at=t(-674),
        last_activity_at=t(-600),
        provenance=FX,
    ),
    Investigation(
        id="CS-2026-0145",
        org_id=ORG,
        title="Test bucket public-access configuration review",
        specimen_id=None,
        finding_ids=["fnd-gd-0145", "fnd-sh-0146"],
        finding_source=FindingProvider.GUARDDUTY,
        priority=TriagePriority.P3,
        owner_id="u-secadmin",
        state=InvestigationState.OPEN,
        created_at=t(-118),
        last_activity_at=t(-100),
        provenance=FX,
    ),
]


def _ev(
    eid: str,
    case: str | None,
    corr: str,
    etype: str,
    source: EventSource,
    at: float,
    summary: str,
    actor: str | None = None,
    resource: str | None = None,
    ingested: float | None = None,
    evidence: list[str] | None = None,
) -> SecurityEvent:
    return SecurityEvent(
        id=eid,
        org_id=ORG,
        case_id=case,
        correlation_id=corr,
        type=etype,
        source=source,
        occurred_at=t(at),
        ingested_at=t(ingested) if ingested is not None else t(at),
        summary=summary,
        actor=actor,
        resource=resource,
        evidence_ids=evidence or [],
        provenance=FX,
    )


C142 = "corr-142-referral"
EVENTS = [
    _ev(
        "evt-142-01",
        "CS-2026-0142",
        C142,
        "document.uploaded",
        EventSource.APPLICATION,
        14.05,
        "Referral_Letter.pdf uploaded to private intake prefix",
        "u-gp",
        "spc-referral-letter",
        evidence=["EV-142-SPC"],
    ),
    _ev(
        "evt-142-02",
        "CS-2026-0142",
        C142,
        "classification.requested",
        EventSource.APPLICATION,
        15.17,
        "Targeted classification job requested",
        "u-analyst",
        "job-0007",
    ),
    _ev(
        "evt-142-03",
        "CS-2026-0142",
        C142,
        "classification_job.started",
        EventSource.MACIE,
        15.2,
        "Macie classification job started",
        None,
        "job-0007",
        ingested=15.4,
    ),
    _ev(
        "evt-142-04",
        "CS-2026-0142",
        C142,
        "finding.published",
        EventSource.MACIE,
        31.4,
        "Macie published SensitiveData:S3Object/Multiple",
        None,
        "fnd-macie-0142",
        ingested=31.7,
        evidence=["EV-142-FND"],
    ),
    _ev(
        "evt-142-05",
        "CS-2026-0142",
        C142,
        "investigation.created",
        EventSource.APPLICATION,
        31.75,
        "Investigation CS-2026-0142 opened from finding",
        "system",
        "CS-2026-0142",
    ),
    _ev(
        "evt-142-06",
        "CS-2026-0142",
        C142,
        "access.evaluated",
        EventSource.APPLICATION,
        40.0,
        "Specialist read access evaluated: ALLOW via active referral grant",
        "u-specialist",
        "spc-referral-letter",
        evidence=["EV-142-AUTHZ-1"],
    ),
    _ev(
        "evt-142-07",
        "CS-2026-0142",
        C142,
        "review.note_added",
        EventSource.REVIEWER,
        48.0,
        "Analyst confirmed object resides in private prefix",
        "u-analyst",
        "CS-2026-0142",
    ),
    _ev(
        "evt-138-01",
        "CS-2026-0138",
        "corr-138",
        "finding.published",
        EventSource.MACIE,
        -675,
        "Macie published SensitiveData:S3Object/Personal",
        None,
        "fnd-macie-0138",
        ingested=-674.6,
    ),
    _ev(
        "evt-138-02",
        "CS-2026-0138",
        "corr-138",
        "investigation.created",
        EventSource.APPLICATION,
        -674,
        "Investigation CS-2026-0138 opened",
        "system",
        "CS-2026-0138",
    ),
    _ev(
        "evt-145-01",
        "CS-2026-0145",
        "corr-145",
        "finding.published",
        EventSource.GUARDDUTY,
        -300,
        "Fixture GuardDuty finding: Block Public Access disabled",
        None,
        "fnd-gd-0145",
        ingested=-299,
    ),
    _ev(
        "evt-145-02",
        "CS-2026-0145",
        "corr-145",
        "finding.published",
        EventSource.SECURITY_HUB,
        -290,
        "Fixture Security Hub control S3.5 FAILED",
        None,
        "fnd-sh-0146",
        ingested=-289,
    ),
    _ev(
        "evt-145-03",
        "CS-2026-0145",
        "corr-145",
        "investigation.created",
        EventSource.APPLICATION,
        -118,
        "Investigation CS-2026-0145 opened",
        "system",
        "CS-2026-0145",
    ),
]

GRANTS = [
    ReferralAccessGrant(
        id="grant-142-specialist",
        org_id=ORG,
        specimen_id="spc-referral-letter",
        grantor_id="u-gp",
        grantee_id="u-specialist",
        purpose="Specialist review of synthetic referral (demonstration)",
        permissions=["read"],
        valid_from=t(35),
        valid_until=t(35 + 60 * 24 * 365),
        status=GrantStatus.ACTIVE,
        provenance=FX,
    ),
]

CONSENTS = [
    ConsentRecord(
        id="consent-142",
        org_id=ORG,
        specimen_id="spc-referral-letter",
        subject_ref="SYN-PATIENT-0142",
        scope="Share referral with named specialist for review",
        recorded_at=t(12),
        provenance=FX,
    ),
]

DECISIONS = [
    AuthorisationDecision(
        id="authz-142-1",
        org_id=ORG,
        principal_id="u-specialist",
        action="document:view",
        resource_id="spc-referral-letter",
        decision=Decision.ALLOW,
        reasons=["policy:specialist-active-referral-grant", "grant:grant-142-specialist"],
        grant_id="grant-142-specialist",
        evaluated_at=t(40),
        correlation_id=C142,
        provenance=FX,
    ),
]

EVIDENCE = [
    EvidenceReference(
        id="EV-142-SPC",
        org_id=ORG,
        case_id="CS-2026-0142",
        kind=EvidenceKind.SPECIMEN,
        target_id="spc-referral-letter",
        label="Specimen metadata",
        summary="Referral_Letter.pdf, 1 page, SSE-KMS (alias/careshield-demo-data)",
        provenance=FX,
    ),
    EvidenceReference(
        id="EV-142-FND",
        org_id=ORG,
        case_id="CS-2026-0142",
        kind=EvidenceKind.FINDING,
        target_id="fnd-macie-0142",
        label="Macie finding",
        summary="NAME ×2, DATE_OF_BIRTH ×1, CUSTOM:CSMED_IDENTIFIER ×1 on page 1",
        provenance=FX,
    ),
    EvidenceReference(
        id="EV-142-AUTHZ-1",
        org_id=ORG,
        case_id="CS-2026-0142",
        kind=EvidenceKind.AUTHORISATION,
        target_id="authz-142-1",
        label="Authorisation decision",
        summary="Specialist view ALLOWED by active grant",
        provenance=FX,
    ),
    EvidenceReference(
        id="EV-142-ENC",
        org_id=ORG,
        case_id="CS-2026-0142",
        kind=EvidenceKind.CONFIGURATION,
        target_id="spc-referral-letter",
        label="Encryption configuration",
        summary="aws:kms with bucket key; not verified against a live HeadObject",
        provenance=FX,
    ),
    EvidenceReference(
        id="EV-138-FND",
        org_id=ORG,
        case_id="CS-2026-0138",
        kind=EvidenceKind.FINDING,
        target_id="fnd-macie-0138",
        label="Macie finding",
        summary="NAME ×3, DATE_OF_BIRTH ×1, ADDRESS ×1",
        provenance=FX,
    ),
    EvidenceReference(
        id="EV-145-GD",
        org_id=ORG,
        case_id="CS-2026-0145",
        kind=EvidenceKind.FINDING,
        target_id="fnd-gd-0145",
        label="GuardDuty finding (fixture)",
        summary="Block Public Access disabled on test bucket",
        provenance=FX,
    ),
    EvidenceReference(
        id="EV-145-SH",
        org_id=ORG,
        case_id="CS-2026-0145",
        kind=EvidenceKind.FINDING,
        target_id="fnd-sh-0146",
        label="Security Hub control (fixture)",
        summary="S3.5 SSL-only requests FAILED",
        provenance=FX,
    ),
]


def _ann(aid: str, dtype: str, label: str, x: float, y: float, w: float, masked: str) -> Annotation:
    return Annotation(
        id=aid,
        specimen_id="spc-referral-letter",
        detection_type=dtype,
        label=label,
        page=1,
        basis="demo_fixture_coordinates",
        x=x,
        y=y,
        w=w,
        h=0.03,
        masked_preview=masked,
    )


# Demonstration coordinates: aligned with the redacted preview layout below. They are NOT derived
# from Macie, which reports page/line locations only (see the page-level annotation for CS-2026-0138).
ANNOTATIONS = [
    _ann("ann-142-name", "NAME", "Patient name", 0.27, 0.215, 0.30, "A••• E••••••"),
    _ann("ann-142-dob", "DATE_OF_BIRTH", "Date of birth", 0.27, 0.255, 0.18, "••/••/19••"),
    _ann("ann-142-csmed", "CUSTOM:CSMED_IDENTIFIER", "Synthetic medical reference", 0.27, 0.295, 0.24, "CSMED-••••21"),
    _ann("ann-142-name2", "NAME", "Patient name (closing)", 0.15, 0.70, 0.28, "A••• E••••••"),
    Annotation(
        id="ann-138-name",
        specimen_id="spc-patient-record",
        detection_type="NAME",
        label="Patient name",
        page=1,
        basis="macie_page_level",
        masked_preview="Page-level finding",
    ),
]


def _ln(y: float, text: str, kind: str = "body", x: float = 0.08) -> PreviewLine:
    return PreviewLine(y=y, x=x, text=text, kind=kind)


# Redacted, synthetic document layouts. Sensitive values are never stored — only field labels.
PREVIEWS: dict[str, list[PreviewLine]] = {
    "spc-referral-letter": [
        _ln(0.06, "RIVERSIDE HEALTH LABORATORY — DEMONSTRATION ENVIRONMENT", "heading"),
        _ln(0.095, "SYNTHETIC DOCUMENT · NOT A REAL PATIENT · FOR SECURITY DEMONSTRATION ONLY", "notice"),
        _ln(0.15, "Specialist Referral", "title"),
        _ln(0.215, "Patient", "label"),
        _ln(0.255, "Date of birth", "label"),
        _ln(0.295, "Medical reference", "label"),
        _ln(0.36, "Dear Specialist,"),
        _ln(0.40, "Thank you for reviewing this synthetic referral. It was generated to demonstrate"),
        _ln(0.43, "privacy discovery and access-control workflows and describes no real person."),
        _ln(0.48, "Reason for referral: specialist opinion requested (synthetic scenario)."),
        _ln(0.51, "Relevant history: summarised in the attached synthetic clinical notes."),
        _ln(0.56, "Access to this referral is limited to the named specialist for the stated purpose."),
        _ln(0.62, "Kind regards,"),
        _ln(0.65, "Referring clinician (synthetic GP)"),
        _ln(0.70, "Re:", "label"),
        _ln(0.90, "Generated by the CareShield synthetic data generator · deterministic fixture", "notice"),
    ],
}


REVIEWS = [
    ReviewDecision(
        id="rev-142-1",
        org_id=ORG,
        case_id="CS-2026-0142",
        reviewer_id="u-analyst",
        decision="note",
        note="Confirmed object resides in private intake prefix; no public ACL observed in fixture configuration.",
        created_at=t(48),
    ),
]
