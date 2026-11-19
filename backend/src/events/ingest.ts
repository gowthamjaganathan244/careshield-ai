/** Idempotent finding ingestion shared by the API refresh path and EventBridge Lambda. */
import type { Investigation, SecurityFinding, Severity, TriagePriority } from "../models";
import type { Store } from "../data/store";
import { recordEvent } from "../services/records";
import { hex, nowIso } from "../utils/ids";

const PRIORITY: Record<Severity, TriagePriority> = { critical: "p1", high: "p2", medium: "p3", low: "p4", informational: "p4" };
const SOURCE = { macie: "macie", guardduty: "guardduty", security_hub: "security_hub" } as const;

export interface IngestResult {
  outcome: "created" | "duplicate_updated" | "duplicate_ignored";
  finding_id: string;
  case_id: string | null;
}

export async function ingestFinding(store: Store, incoming: SecurityFinding, now = nowIso()): Promise<IngestResult> {
  const finding = structuredClone(incoming);
  const existing = (await store.findings.listByOrg(finding.org_id)).find(
    (f) => f.provider === finding.provider && f.provider_finding_id === finding.provider_finding_id,
  );
  if (existing) {
    // Same underlying provider finding: never create a second case.
    if (finding.last_observed_at > existing.last_observed_at) {
      await store.findings.put({ ...existing, last_observed_at: finding.last_observed_at, detections: finding.detections.length ? finding.detections : existing.detections });
      return { outcome: "duplicate_updated", finding_id: existing.id, case_id: existing.investigation_id };
    }
    return { outcome: "duplicate_ignored", finding_id: existing.id, case_id: existing.investigation_id };
  }

  if (finding.job_id) {
    const job = (await store.jobs.listByOrg(finding.org_id)).find((j) => j.provider_job_id === finding.job_id);
    if (job) finding.job_id = job.id;
  }
  finding.triage_priority = PRIORITY[finding.provider_severity];
  const corr = `corr-${hex(12)}`;
  let kase: Investigation | undefined;
  const spec = finding.specimen_id ? await store.specimens.get(finding.specimen_id) : undefined;
  if (spec) {
    if (spec.org_id !== finding.org_id) throw new Error("finding organisation does not match specimen organisation");
    await store.specimens.put({ ...spec, classification_status: "classified" });
    kase = (await store.investigations.listByOrg(finding.org_id)).find((c) => c.specimen_id === spec.id && c.state !== "closed");
  }
  if (!kase) {
    kase = {
      id: `CS-${now.slice(0, 4)}-${hex(4).toUpperCase()}`,
      org_id: finding.org_id,
      title: finding.title.slice(0, 140),
      specimen_id: spec ? spec.id : null,
      finding_ids: [],
      finding_source: finding.provider,
      priority: finding.triage_priority,
      owner_id: "u-analyst",
      state: "open",
      created_at: now,
      last_activity_at: now,
      scenario: null,
      provenance: "application",
    };
    await recordEvent(store, {
      org_id: finding.org_id, case_id: kase.id, correlation_id: corr, type: "investigation.created", source: "application",
      occurred_at: now, ingested_at: now, summary: `Investigation ${kase.id} opened from ${finding.provider} finding`, actor: "system", resource: kase.id,
    });
  }
  finding.investigation_id = kase.id;
  await store.investigations.put({ ...kase, finding_ids: [...kase.finding_ids, finding.id], last_activity_at: now });
  await store.findings.put(finding);
  const evId = `EV-${hex(8).toUpperCase()}`;
  await store.evidence.put({
    id: evId, org_id: finding.org_id, case_id: kase.id, kind: "finding", target_id: finding.id, label: `${finding.provider} finding`,
    summary: finding.detections.map((d) => `${d.type} ×${d.count}`).join(", ") || finding.type, provenance: finding.provenance,
  });
  await recordEvent(store, {
    org_id: finding.org_id, case_id: kase.id, correlation_id: corr, type: "finding.published", source: SOURCE[finding.provider],
    occurred_at: finding.first_observed_at, ingested_at: now, summary: `${finding.provider} published ${finding.type}`, actor: null,
    resource: finding.id, evidence_ids: [evId], provenance: finding.provenance,
  });
  return { outcome: "created", finding_id: finding.id, case_id: kase.id };
}

