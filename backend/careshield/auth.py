"""Authentication: resolve the calling principal.

* ``cognito`` mode — API Gateway's JWT authorizer validates the Cognito token
  (signature, issuer, audience, expiry) before Lambda runs. We read the
  verified claims from the Lambda event and reject requests without them.
* ``demo`` mode — local synthetic development only (enforced in config): the
  caller selects a synthetic identity with ``X-CareShield-Demo-User``.
"""

from __future__ import annotations

from dataclasses import dataclass

from fastapi import Request

from .config import Settings
from .errors import ApiError
from .models import Role, User
from .store import InMemoryStore

DEMO_HEADER = "x-careshield-demo-user"


@dataclass(frozen=True)
class Principal:
    id: str
    org_id: str
    display_name: str
    roles: frozenset[Role]
    mfa: bool
    auth_method: str

    def has(self, *roles: Role) -> bool:
        return bool(self.roles.intersection(roles))


def _from_user(user: User, method: str) -> Principal:
    return Principal(
        id=user.id,
        org_id=user.org_id,
        display_name=user.display_name,
        roles=frozenset(user.roles),
        mfa=user.mfa_enrolled,
        auth_method=method,
    )


def _cognito_claims(request: Request) -> dict[str, object] | None:
    event = request.scope.get("aws.event") or {}
    ctx = event.get("requestContext", {}) if isinstance(event, dict) else {}
    claims = ctx.get("authorizer", {}).get("jwt", {}).get("claims")
    return claims if isinstance(claims, dict) else None


def resolve_principal(request: Request, settings: Settings, store: InMemoryStore) -> Principal:
    if settings.auth_mode == "demo":
        user_id = request.headers.get(DEMO_HEADER)
        if not user_id:
            raise ApiError(401, "unauthenticated", "Authentication required")
        user = store.users.get(user_id)
        if user is None:
            raise ApiError(401, "unauthenticated", "Unknown identity")
        return _from_user(user, "demo-synthetic")

    claims = _cognito_claims(request)
    if not claims or "sub" not in claims:
        raise ApiError(401, "unauthenticated", "Authentication required")
    user = store.users.get(str(claims.get("custom:careshield_user_id", claims["sub"])))
    if user is None:
        raise ApiError(403, "forbidden", "No CareShield profile for this identity")
    principal = _from_user(user, "cognito")
    if principal.has(Role.SECURITY_ADMIN) and not principal.mfa:
        raise ApiError(403, "mfa_required", "Administrator accounts require MFA")
    return principal
