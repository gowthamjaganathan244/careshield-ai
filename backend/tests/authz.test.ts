import { describe, expect, it } from "vitest";
import { InMemoryStore } from "../src/data/store";
import type { Principal } from "../src/security/auth";
import { Authoriser } from "../src/security/authz";

async function principal(store: InMemoryStore, id: string): Promise<Principal> {
  const u = (await store.users.get(id))!;
  return { id: u.id, org_id: u.org_id, display_name: u.display_name, roles: new Set(u.roles), mfa: u.mfa_enrolled, auth_method: "test" };
}

async function view(store: InMemoryStore, userId: string, when?: Date) {
  const authz = new Authoriser(store, when ? () => when : undefined);
  const spec = (await store.specimens.get("spc-referral-letter"))!;
  return (await authz.evaluate({ principal: await principal(store, userId), action: "document:view", resourceId: spec.id, resourceOrg: spec.org_id, correlationId: "c", specimen: spec })).decision;
}

describe("Authoriser", () => {
  it("default-denies unknown actions", async () => {
    const s = InMemoryStore.seeded();
    const d = await new Authoriser(s).evaluate({ principal: await principal(s, "u-secadmin"), action: "evidence:delete", resourceId: "x", resourceOrg: "org-riverside", correlationId: "c" });
    expect(d.decision).toBe("deny");
    expect(d.reasons).toEqual(["deny:unknown-action"]);
  });

  it("allows a specialist with an active grant", async () => {
    expect(await view(InMemoryStore.seeded(), "u-specialist")).toBe("allow");
  });

  it("applies withdrawal on the very next request", async () => {
    const s = InMemoryStore.seeded();
    expect(await view(s, "u-specialist")).toBe("allow");
    const g = (await s.grants.get("grant-142-specialist"))!;
    await s.grants.put({ ...g, status: "withdrawn" });
    expect(await view(s, "u-specialist")).toBe("deny");
  });

  it("denies outside the grant validity window", async () => {
    const s = InMemoryStore.seeded();
    const g = (await s.grants.get("grant-142-specialist"))!;
    expect(await view(s, "u-specialist", new Date(Date.parse(g.valid_until) + 1000))).toBe("deny");
    expect(await view(s, "u-specialist", new Date(Date.parse(g.valid_from) - 1000))).toBe("deny");
  });

  it("allows the owning GP and denies raw access to analysts", async () => {
    const s = InMemoryStore.seeded();
    expect(await view(s, "u-gp")).toBe("allow");
    expect(await view(s, "u-analyst")).toBe("deny");
  });

  it("denies clinic admins on referrals they do not own", async () => {
    expect(await view(InMemoryStore.seeded(), "u-clinicadmin")).toBe("deny");
  });

  it("denies other organisations even with a matching role", async () => {
    const s = InMemoryStore.seeded();
    const d = await new Authoriser(s).evaluate({ principal: await principal(s, "u-outsider"), action: "case:read", resourceId: "CS-2026-0142", resourceOrg: "org-riverside", correlationId: "c" });
    expect(d.reasons).toEqual(["deny:organisation-mismatch"]);
  });

  it("specialists cannot grant access", async () => {
    const s = InMemoryStore.seeded();
    const d = await new Authoriser(s).evaluate({ principal: await principal(s, "u-specialist"), action: "referral:grant", resourceId: "spc", resourceOrg: "org-riverside", correlationId: "c" });
    expect(d.decision).toBe("deny");
  });

  it("records decisions to the audit log", async () => {
    const s = InMemoryStore.seeded();
    const authz = new Authoriser(s, () => new Date("2026-11-18T00:00:00Z"));
    const d = await authz.evaluate({ principal: await principal(s, "u-analyst"), action: "referral:grant", resourceId: "spc", resourceOrg: "org-riverside", correlationId: "corr-x" });
    await authz.record(d, "CS-2026-0142");
    const last = s.audit.all().at(-1)!;
    expect([last.result, last.correlation_id, last.case_id]).toEqual(["denied", "corr-x", "CS-2026-0142"]);
  });
});
