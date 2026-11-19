import { afterEach, describe, expect, it } from "vitest";
import { InMemoryStore } from "../src/data/store";
import { processEvent } from "../src/handlers/ingest";
import { macieRaw } from "./raw";

const eb = (detail: unknown, source = "aws.macie", dtype = "Macie Finding", account = "111122223333") => ({
  id: "evt-1", source, "detail-type": dtype, account, region: "ap-southeast-2", detail,
});

describe("EventBridge ingestion handler", () => {
  afterEach(() => delete process.env.EXPECTED_ACCOUNT_ID);

  it("creates a finding and case for a valid event", async () => {
    const s = InMemoryStore.seeded();
    const out = await processEvent(eb(macieRaw({ fid: "eb-1" })), s, "org-riverside");
    expect(out.status).toBe("created");
    expect(s.investigations.items.has(String((out as { case_id: string }).case_id))).toBe(true);
  });

  it("is idempotent for replayed events", async () => {
    const s = InMemoryStore.seeded();
    expect((await processEvent(eb(macieRaw({ fid: "eb-2" })), s, "org-riverside")).status).toBe("created");
    expect((await processEvent(eb(macieRaw({ fid: "eb-2" })), s, "org-riverside")).status).toBe("duplicate_ignored");
    expect(s.findings.all().filter((f) => f.provider_finding_id === "eb-2")).toHaveLength(1);
  });

  it.each([
    ["forged source", eb(macieRaw(), "custom.attacker")],
    ["wrong detail-type", eb(macieRaw(), "aws.macie", "Something Else")],
    ["non-object detail", eb("not-an-object")],
    ["malformed finding", eb({ id: "x" })],
  ])("rejects %s", async (_n, event) => {
    const s = InMemoryStore.seeded();
    const before = s.findings.all().length;
    expect((await processEvent(event, s, "org-riverside")).status).toBe("rejected");
    expect(s.findings.all().length).toBe(before);
  });

  it("rejects account mismatches when pinned", async () => {
    process.env.EXPECTED_ACCOUNT_ID = "999999999999";
    expect((await processEvent(eb(macieRaw({ fid: "eb-3" })), InMemoryStore.seeded(), "org-riverside")).status).toBe("rejected");
  });

  it("propagates unexpected failures so EventBridge retries", async () => {
    const s = InMemoryStore.seeded();
    s.findings.listByOrg = async () => {
      throw new Error("DynamoDB unavailable");
    };
    await expect(processEvent(eb(macieRaw({ fid: "eb-4" })), s, "org-riverside")).rejects.toThrow("DynamoDB unavailable");
  });
});
