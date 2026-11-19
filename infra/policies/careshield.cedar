// CareShield AI — reference Cedar policies (Amazon Verified Permissions).
// Mirrors the default-deny local policy engine in backend/src/security/authz.ts.
// Current referral-grant state is supplied in `context` on every request (never from a token).

// Organisation boundary: never allow cross-organisation access.
forbid (principal, action, resource) when { principal.org_id != resource.org_id };

// Specialists: document view only with an active, unexpired referral grant.
permit (principal in CareShield::Role::"specialist", action == CareShield::Action::"document:view", resource)
when { context.grant_active == true && context.grant_expires_epoch > context.now_epoch };

// Owners (referring clinician / clinic administrator) may view their own documents.
permit (principal, action == CareShield::Action::"document:view", resource)
when { resource.owner_id == principal.id };

// Security analysts: redacted views and investigations only — never raw documents.
permit (principal in CareShield::Role::"security_analyst",
        action in [CareShield::Action::"document:view_redacted", CareShield::Action::"case:read", CareShield::Action::"ai:analyze"],
        resource);

// Closing an investigation is reserved for security administrators.
permit (principal in CareShield::Role::"security_admin", action == CareShield::Action::"case:close", resource);
