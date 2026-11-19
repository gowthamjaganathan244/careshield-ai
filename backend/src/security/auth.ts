/**
 * Authentication: resolve the calling principal.
 *  - cognito: API Gateway's JWT authorizer has already validated signature,
 *    issuer, audience and expiry; verified claims arrive in the event.
 *  - demo: local synthetic mode only (enforced in config) — X-CareShield-Demo-User.
 */
import type { Role, User } from "../models";
import type { Store } from "../data/store";
import type { Settings } from "../utils/config";
import { ApiError } from "../utils/errors";

export const DEMO_HEADER = "x-careshield-demo-user";

export interface Principal {
  id: string;
  org_id: string;
  display_name: string;
  roles: ReadonlySet<Role>;
  mfa: boolean;
  auth_method: string;
}

export const hasRole = (p: Principal, ...roles: Role[]) => roles.some((r) => p.roles.has(r));

const fromUser = (u: User, method: string): Principal => ({
  id: u.id,
  org_id: u.org_id,
  display_name: u.display_name,
  roles: new Set(u.roles),
  mfa: u.mfa_enrolled,
  auth_method: method,
});

export async function resolvePrincipal(
  headers: Record<string, string>,
  claims: Record<string, unknown> | undefined,
  settings: Settings,
  store: Store,
): Promise<Principal> {
  if (settings.authMode === "demo") {
    const id = headers[DEMO_HEADER];
    if (!id) throw new ApiError(401, "unauthenticated", "Authentication required");
    const user = await store.users.get(id);
    if (!user) throw new ApiError(401, "unauthenticated", "Unknown identity");
    return fromUser(user, "demo-synthetic");
  }
  if (!claims || typeof claims.sub !== "string") throw new ApiError(401, "unauthenticated", "Authentication required");
  const userId = typeof claims["custom:careshield_user_id"] === "string" ? (claims["custom:careshield_user_id"] as string) : claims.sub;
  const user = await store.users.get(userId);
  if (!user) throw new ApiError(403, "forbidden", "No CareShield profile for this identity");
  const p = fromUser(user, "cognito");
  // Cognito enforces MFA for the admin group; this is a defence-in-depth check.
  if (hasRole(p, "security_admin") && !p.mfa) throw new ApiError(403, "mfa_required", "Administrator accounts require MFA");
  return p;
}
