/** Helpers to append security events and audit entries consistently. */
import type { EventSource, SecurityEvent } from "../models";
import type { Store } from "../data/store";
import { newId, nowIso } from "../utils/ids";
import type { Ctx } from "./context";

export async function recordEvent(
  store: Store,
  e: Omit<SecurityEvent, "id" | "ingested_at" | "provenance" | "evidence_ids"> & Partial<Pick<SecurityEvent, "provenance" | "evidence_ids" | "ingested_at">>,
): Promise<SecurityEvent> {
  const ev: SecurityEvent = {
    id: newId("evt"),
    ingested_at: e.ingested_at ?? nowIso(),
    provenance: e.provenance ?? "application",
    evidence_ids: e.evidence_ids ?? [],
    ...e,
  };
  await store.events.put(ev);
  return ev;
}

export async function audit(
  ctx: Ctx,
  action: string,
  resource: string,
  result: "success" | "denied" | "failure",
  opts: { caseId?: string | null; source?: EventSource; metadata?: Record<string, string | number | boolean | null> } = {},
): Promise<void> {
  await ctx.store.audit.append({
    id: newId("aud"),
    org_id: ctx.principal.org_id,
    timestamp: nowIso(),
    actor: ctx.principal.id,
    resource,
    action,
    result,
    source: opts.source ?? "application",
    case_id: opts.caseId ?? null,
    correlation_id: ctx.correlationId,
    ...(opts.metadata ? { metadata: opts.metadata } : {}),
  });
}

export async function appEvent(ctx: Ctx, type: string, summary: string, resource: string, opts: { caseId?: string | null; source?: EventSource } = {}) {
  const now = nowIso();
  return recordEvent(ctx.store, {
    org_id: ctx.principal.org_id, case_id: opts.caseId ?? null, correlation_id: ctx.correlationId, type, source: opts.source ?? "application",
    occurred_at: now, ingested_at: now, summary, actor: ctx.principal.id, resource,
  });
}
