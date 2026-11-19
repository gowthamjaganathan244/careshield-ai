"""Application state store.

``InMemoryStore`` backs synthetic mode and tests. A DynamoDB-backed store with
the same surface is used in AWS mode (see ``dynamo_store.py`` once deployed).

The audit log is append-only at the API surface: there are deliberately no
update or delete operations for audit events. This is *not* an immutable audit
system by itself — in AWS mode, tamper resistance comes from least-privilege
IAM (no Update/Delete on audit items) and CloudTrail evidence retention.
"""

from __future__ import annotations

import copy
import threading
from collections.abc import Iterable
from typing import Any

from . import fixtures
from .models import (
    AIAnalysis,
    Annotation,
    AuditEvent,
    AuthorisationDecision,
    ClassificationJob,
    ConsentRecord,
    CustomIdentifier,
    EvidenceReference,
    Investigation,
    Organisation,
    PreviewLine,
    ReferralAccessGrant,
    ReviewDecision,
    SecurityEvent,
    SecurityFinding,
    Specimen,
    User,
)
from .validation import PendingUpload


class InMemoryStore:
    def __init__(self) -> None:
        self._lock = threading.RLock()
        self.organisations: dict[str, Organisation] = {}
        self.users: dict[str, User] = {}
        self.specimens: dict[str, Specimen] = {}
        self.jobs: dict[str, ClassificationJob] = {}
        self.findings: dict[str, SecurityFinding] = {}
        self.custom_identifiers: dict[str, CustomIdentifier] = {}
        self.investigations: dict[str, Investigation] = {}
        self.events: dict[str, SecurityEvent] = {}
        self.evidence: dict[str, EvidenceReference] = {}
        self.annotations: dict[str, Annotation] = {}
        self.grants: dict[str, ReferralAccessGrant] = {}
        self.consents: dict[str, ConsentRecord] = {}
        self.decisions: dict[str, AuthorisationDecision] = {}
        self.analyses: dict[str, AIAnalysis] = {}
        self.reviews: dict[str, ReviewDecision] = {}
        self.previews: dict[str, list[PreviewLine]] = {}
        self._audit: list[AuditEvent] = []
        # Upload authorisations awaiting confirmation (short-lived).
        self.pending_uploads: dict[str, PendingUpload] = {}
        # Provider finding IDs already ingested — enforces idempotent ingestion.
        self.ingested_provider_ids: set[str] = set()

    # ----------------------------------------------------------------- seeding
    @classmethod
    def seeded(cls) -> InMemoryStore:
        s = cls()
        s._load(s.organisations, fixtures.ORGANISATIONS)
        s._load(s.users, fixtures.USERS)
        s._load(s.specimens, fixtures.SPECIMENS)
        s._load(s.jobs, fixtures.JOBS)
        s._load(s.findings, fixtures.FINDINGS)
        s._load(s.custom_identifiers, fixtures.CUSTOM_IDENTIFIERS)
        s._load(s.investigations, fixtures.INVESTIGATIONS)
        s._load(s.events, fixtures.EVENTS)
        s._load(s.evidence, fixtures.EVIDENCE)
        s._load(s.annotations, fixtures.ANNOTATIONS)
        s._load(s.grants, fixtures.GRANTS)
        s._load(s.consents, fixtures.CONSENTS)
        s._load(s.decisions, fixtures.DECISIONS)
        s._load(s.reviews, fixtures.REVIEWS)
        s.previews = {k: [line.model_copy() for line in v] for k, v in fixtures.PREVIEWS.items()}
        s.ingested_provider_ids = {f.provider_finding_id for f in fixtures.FINDINGS}
        return s

    @staticmethod
    def _load(target: dict[str, Any], items: Iterable[Any]) -> None:
        for item in items:
            target[item.id] = copy.deepcopy(item)

    @property
    def lock(self) -> threading.RLock:
        return self._lock

    # ----------------------------------------------------------------- audit
    def append_audit(self, event: AuditEvent) -> None:
        with self._lock:
            self._audit.append(event.model_copy(deep=True))

    def audit_events(self) -> list[AuditEvent]:
        with self._lock:
            return [e.model_copy(deep=True) for e in self._audit]
