"""Per-request context: principal, correlation ID and authorisation helper."""

from __future__ import annotations

import base64
import binascii
from dataclasses import dataclass
from typing import Annotated

from fastapi import Depends, Query, Request
from pydantic import BaseModel

from ..auth import Principal, resolve_principal
from ..authz import Authoriser
from ..config import Settings
from ..errors import ApiError
from ..models import AuthorisationDecision, Decision, Specimen
from ..store import InMemoryStore

# Actions whose ALLOW decisions are also recorded (denials are always recorded).
SENSITIVE_ACTIONS = frozenset(
    {
        "document:view",
        "document:view_redacted",
        "document:upload",
        "classification:request",
        "case:update",
        "case:close",
        "ai:analyze",
        "ai:review",
        "referral:create",
        "referral:grant",
        "referral:withdraw",
        "report:generate",
    }
)


@dataclass
class RequestContext:
    principal: Principal
    correlation_id: str
    store: InMemoryStore
    authz: Authoriser
    settings: Settings

    def require(
        self,
        action: str,
        resource_id: str,
        resource_org: str,
        *,
        case_id: str | None = None,
        specimen: Specimen | None = None,
    ) -> AuthorisationDecision:
        decision = self.authz.evaluate(
            self.principal, action, resource_id, resource_org, self.correlation_id, specimen=specimen
        )
        if decision.decision == Decision.DENY or action in SENSITIVE_ACTIONS:
            self.authz.record(decision, case_id=case_id)
        if decision.decision == Decision.DENY:
            if "deny:organisation-mismatch" in decision.reasons:
                # Do not disclose the existence of other tenants' resources.
                raise ApiError(404, "not_found", "Resource not found")
            raise ApiError(403, "forbidden", "You are not authorised to perform this action")
        return decision

    def require_org_action(self, action: str) -> AuthorisationDecision:
        return self.require(action, self.principal.org_id, self.principal.org_id)


def get_context(request: Request) -> RequestContext:
    state = request.app.state
    principal = resolve_principal(request, state.settings, state.store)
    return RequestContext(
        principal=principal,
        correlation_id=request.state.correlation_id,
        store=state.store,
        authz=state.authz,
        settings=state.settings,
    )


Ctx = Annotated[RequestContext, Depends(get_context)]


# --------------------------------------------------------------------------- pagination


class Page[T](BaseModel):
    items: list[T]
    next_cursor: str | None = None
    total: int


def _decode(cursor: str | None) -> int:
    if not cursor:
        return 0
    try:
        value = int(base64.urlsafe_b64decode(cursor.encode()).decode())
    except (ValueError, binascii.Error, UnicodeDecodeError) as exc:
        raise ApiError(400, "invalid_cursor", "Invalid pagination cursor") from exc
    if value < 0:
        raise ApiError(400, "invalid_cursor", "Invalid pagination cursor")
    return value


def paginate[T](items: list[T], limit: int, cursor: str | None) -> Page[T]:
    start = _decode(cursor)
    chunk = items[start : start + limit]
    nxt = start + limit
    next_cursor = base64.urlsafe_b64encode(str(nxt).encode()).decode() if nxt < len(items) else None
    return Page[T](items=chunk, next_cursor=next_cursor, total=len(items))


Limit = Annotated[int, Query(ge=1, le=100)]
Cursor = Annotated[str | None, Query(max_length=64)]
