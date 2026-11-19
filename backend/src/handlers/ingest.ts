/**
 * EventBridge → Lambda finding ingestion (Macie, GuardDuty, Security Hub).
 *  - Only expected aws.* sources / detail-types are accepted (aws.* sources on the
 *    default bus can only be emitted by AWS services, limiting forgery); optional
 *    account pinning via EXPECTED_ACCOUNT_ID.
 *  - Schema-invalid events are logged (no sensitive content) and dropped.
 *  - Other failures are thrown so Lambda/EventBridge retry, then route to the DLQ.
 *  - Ingestion is idempotent on the provider finding ID.
 */
import type { EventBridgeEvent } from "aws-lambda";
import { createDynamoStore } from "../data/dynamo";
import type { Store } from "../data/store";
import { ingestFinding, type IngestResult } from "../events/ingest";
import { InvalidFinding, normaliseGuardDuty, normaliseMacie, normaliseSecurityHub } from "../events/normalise";
import type { SecurityFinding } from "../models";
import { loadSettings } from "../utils/config";

const ACCEPTED = new Set(["aws.macie|Macie Finding", "aws.guardduty|GuardDuty Finding", "aws.securityhub|Security Hub Findings - Imported"]);

class RejectedEvent extends Error {}

type AnyEvent = EventBridgeEvent<string, unknown> | Record<string, unknown>;

function validate(event: AnyEvent): { source: string; detail: Record<string, unknown> } {
  const e = event as Record<string, unknown>;
  const source = String(e.source);
  if (!ACCEPTED.has(`${source}|${String(e["detail-type"])}`)) throw new RejectedEvent(`unexpected source/detail-type: ${source}/${String(e["detail-type"])}`);
  if (!e.detail || typeof e.detail !== "object" || Array.isArray(e.detail)) throw new RejectedEvent("detail is not an object");
  const expected = process.env.EXPECTED_ACCOUNT_ID;
  if (expected && e.account !== expected) throw new RejectedEvent("event account does not match this deployment");
  return { source, detail: e.detail as Record<string, unknown> };
}

function normalise(source: string, detail: Record<string, unknown>, orgId: string): SecurityFinding[] {
  if (source === "aws.macie") return [normaliseMacie(detail, orgId, "live_aws")];
  if (source === "aws.guardduty") return [normaliseGuardDuty(detail, orgId, "live_aws")];
  const findings = detail.findings;
  if (!Array.isArray(findings) || findings.length === 0) throw new InvalidFinding("Security Hub event has no findings");
  return findings.map((f) => normaliseSecurityHub(f as Record<string, unknown>, orgId, "live_aws"));
}

export async function processEvent(event: AnyEvent, store: Store, orgId: string) {
  let findings: SecurityFinding[];
  let source: string;
  try {
    const v = validate(event);
    source = v.source;
    findings = normalise(v.source, v.detail, orgId);
  } catch (err) {
    if (err instanceof RejectedEvent || err instanceof InvalidFinding) {
      console.warn(JSON.stringify({ msg: "event rejected", reason: err.message, event_id: (event as Record<string, unknown>).id }));
      return { status: "rejected" as const, reason: err.message };
    }
    throw err;
  }
  const results: IngestResult[] = [];
  for (const f of findings) results.push(await ingestFinding(store, f));
  for (const r of results) console.info(JSON.stringify({ msg: "finding ingested", ...r, source, event_id: (event as Record<string, unknown>).id }));
  return { status: results[0]!.outcome, finding_id: results[0]!.finding_id, case_id: results[0]!.case_id, results: results.map((r) => r.outcome) };
}

let store: Store | undefined;
export async function handler(event: AnyEvent) {
  const s = loadSettings();
  store ??= createDynamoStore({ region: s.region, table: s.tableName!, auditTable: s.auditTableName! });
  return processEvent(event, store, process.env.ORG_ID ?? "org-riverside");
}
