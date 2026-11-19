"""Default-deny authorisation.

The local policy engine mirrors the Cedar policies in
``infra/policies/*.cedar`` (deployed to Amazon Verified Permissions via SAM). In AWS mode the same decision can
be delegated to Amazon Verified Permissions; either way, *current* referral
grant state is read from the store on every request — never from a token.

The AI model never participates in authorisation decisions.
"""

from __future__ import annotations

import uuid
from collections.abc import Callable
from datetime import UTC, datetime

from .auth import Principal
from .models import (
    AuditEvent,
    AuthorisationDecision,
    Decision,
    EventSource,
    GrantStatus,
    Role,
    Specimen,
)
from .store import InMemoryStore

SA, AN, CA, GP, SP = (
    Role.SECURITY_ADMIN,
    Role.SECURITY_ANALYST,
    Role.CLINIC_ADMIN,
    Role.REFERRING_CLINICIAN,
    Role.SPECIALIST,
)

# Role → permitted actions (resource-independent part of the policy).
ROLE_ACTIONS: dict[str, frozenset[Role]] = {
    "environment:read": frozenset({SA, AN, CA, GP, SP}),
    "document:list": frozenset({SA, AN, CA, GP, SP}),
    "document:read_metadata": frozenset({SA, AN, CA, GP, SP}),
    "document:view_redacted": frozenset({SA, AN}),
    "document:view": frozenset({CA, GP, SP}),  # further constrained per resource below
    "document:upload": frozenset({SA, CA, GP}),
    "classification:request": frozenset({SA, AN}),
    "classification:read": frozenset({SA, AN}),
    "finding:read": frozenset({SA, AN}),
    "finding:update": frozenset({SA, AN}),
    "case:read": frozenset({SA, AN}),
    "case:update": frozenset({SA, AN}),
    "case:note": frozenset({SA, AN}),
    "case:close": frozenset({SA}),
    "ai:analyze": frozenset({SA, AN}),
    "ai:review": frozenset({SA, AN}),
    "threat:read": frozenset({SA, AN}),
    "referral:create": frozenset({GP}),
    "referral:grant": frozenset({GP, CA, SA}),
    "referral:withdraw": frozenset({GP, CA, SA}),
    "referral:read": frozenset({SA, AN, CA, GP, SP}),
    "audit:read": frozenset({SA, AN, CA}),
    "report:generate": frozenset({SA, AN}),
    "posture:read": frozenset({SA, AN}),
}


def now() -> datetime:
    return datetime.now(UTC)


class Authoriser:
    def __init__(self, store: InMemoryStore, clock: Callable[[], datetime] = now) -> None:
        self.store = store
        self.clock = clock

    def evaluate(
        self,
        principal: Principal,
        action: str,
        resource_id: str,
        resource_org: str,
        correlation_id: str,
        specimen: Specimen | None = None,
    ) -> AuthorisationDecision:
        reasons: list[str] = []
        decision = Decision.DENY
        grant_id: str | None = None

        allowed_roles = ROLE_ACTIONS.get(action)
        if allowed_roles is None:
            reasons.append("deny:unknown-action")
        elif principal.org_id != resource_org:
            reasons.append("deny:organisation-mismatch")
        elif not principal.roles.intersection(allowed_roles):
            reasons.append("deny:role-not-permitted")
        elif action == "document:view":
            decision, grant_id, reasons = self._document_view(principal, specimen)
        else:
            decision = Decision.ALLOW
            reasons.append(f"policy:role-{sorted(r.value for r in principal.roles & allowed_roles)[0]}")

        result = AuthorisationDecision(
            id=f"authz-{uuid.uuid4().hex[:12]}",
            org_id=principal.org_id,
            principal_id=principal.id,
            action=action,
            resource_id=resource_id,
            decision=decision,
            reasons=reasons,
            grant_id=grant_id,
            evaluated_at=self.clock(),
            correlation_id=correlation_id,
        )
        return result

    def _document_view(self, principal: Principal, specimen: Specimen | None) -> tuple[Decision, str | None, list[str]]:
        if specimen is None:
            return Decision.DENY, None, ["deny:resource-not-found"]
        if principal.has(CA, GP) and specimen.owner_id == principal.id:
            return Decision.ALLOW, None, ["policy:owner-access"]
        if principal.has(CA) and specimen.kind != "referral_letter":
            return Decision.ALLOW, None, ["policy:clinic-admin-clinical-records"]
        if principal.has(SP):
            # Authoritative, current grant state — evaluated fresh on every request.
            current = self.clock()
            with self.store.lock:
                for grant in self.store.grants.values():
                    if grant.specimen_id != specimen.id or grant.grantee_id != principal.id:
                        continue
                    if grant.status == GrantStatus.WITHDRAWN:
                        continue
                    if not (grant.valid_from <= current <= grant.valid_until):
                        continue
                    if "read" in grant.permissions:
                        return (
                            Decision.ALLOW,
                            grant.id,
                            ["policy:specialist-active-referral-grant", f"grant:{grant.id}"],
                        )
            return Decision.DENY, None, ["deny:no-active-referral-grant"]
        return Decision.DENY, None, ["deny:not-owner-or-grantee"]

    def record(self, decision: AuthorisationDecision, case_id: str | None = None) -> None:
        """Persist the decision and an audit event (denials included)."""
        with self.store.lock:
            self.store.decisions[decision.id] = decision
        self.store.append_audit(
            AuditEvent(
                id=f"aud-{uuid.uuid4().hex[:12]}",
                org_id=decision.org_id,
                timestamp=decision.evaluated_at,
                actor=decision.principal_id,
                resource=decision.resource_id,
                action=decision.action,
                result="success" if decision.decision == Decision.ALLOW else "denied",
                source=EventSource.APPLICATION,
                case_id=case_id,
                correlation_id=decision.correlation_id,
            )
        )
