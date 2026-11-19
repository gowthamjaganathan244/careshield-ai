from __future__ import annotations

from datetime import UTC, datetime, timedelta

from careshield.auth import Principal
from careshield.authz import Authoriser
from careshield.models import Decision, GrantStatus, Role
from careshield.store import InMemoryStore


def principal(store: InMemoryStore, user_id: str) -> Principal:
    u = store.users[user_id]
    return Principal(
        id=u.id,
        org_id=u.org_id,
        display_name=u.display_name,
        roles=frozenset(u.roles),
        mfa=u.mfa_enrolled,
        auth_method="test",
    )


def view(store: InMemoryStore, user_id: str, when: datetime | None = None) -> Decision:
    authz = Authoriser(store, clock=lambda: when) if when else Authoriser(store)
    spec = store.specimens["spc-referral-letter"]
    return authz.evaluate(
        principal(store, user_id), "document:view", spec.id, spec.org_id, "corr-test", specimen=spec
    ).decision


def test_unknown_action_default_denied(store: InMemoryStore) -> None:
    d = Authoriser(store).evaluate(principal(store, "u-secadmin"), "evidence:delete", "x", "org-riverside", "c")
    assert d.decision == Decision.DENY and d.reasons == ["deny:unknown-action"]


def test_specialist_allowed_with_active_grant(store: InMemoryStore) -> None:
    assert view(store, "u-specialist") == Decision.ALLOW


def test_withdrawal_takes_effect_on_next_request(store: InMemoryStore) -> None:
    assert view(store, "u-specialist") == Decision.ALLOW
    store.grants["grant-142-specialist"].status = GrantStatus.WITHDRAWN
    assert view(store, "u-specialist") == Decision.DENY


def test_expired_grant_denied(store: InMemoryStore) -> None:
    grant = store.grants["grant-142-specialist"]
    assert view(store, "u-specialist", when=grant.valid_until + timedelta(seconds=1)) == Decision.DENY
    assert view(store, "u-specialist", when=grant.valid_from - timedelta(seconds=1)) == Decision.DENY


def test_owner_gp_allowed_and_analyst_cannot_view_raw(store: InMemoryStore) -> None:
    assert view(store, "u-gp") == Decision.ALLOW
    assert view(store, "u-analyst") == Decision.DENY


def test_clinic_admin_cannot_view_referral_they_do_not_own(store: InMemoryStore) -> None:
    assert view(store, "u-clinicadmin") == Decision.DENY


def test_other_org_denied_even_with_matching_role(store: InMemoryStore) -> None:
    d = Authoriser(store).evaluate(principal(store, "u-outsider"), "case:read", "CS-2026-0142", "org-riverside", "c")
    assert d.reasons == ["deny:organisation-mismatch"]


def test_specialist_cannot_grant_access(store: InMemoryStore) -> None:
    d = Authoriser(store).evaluate(
        principal(store, "u-specialist"), "referral:grant", "spc-referral-letter", "org-riverside", "c"
    )
    assert d.decision == Decision.DENY


def test_decisions_are_audited(store: InMemoryStore) -> None:
    authz = Authoriser(store, clock=lambda: datetime(2026, 11, 18, tzinfo=UTC))
    d = authz.evaluate(principal(store, "u-analyst"), "referral:grant", "spc", "org-riverside", "corr-x")
    authz.record(d, case_id="CS-2026-0142")
    last = store.audit_events()[-1]
    assert last.result == "denied" and last.correlation_id == "corr-x" and last.case_id == "CS-2026-0142"
    assert Role.SECURITY_ANALYST in principal(store, "u-analyst").roles
