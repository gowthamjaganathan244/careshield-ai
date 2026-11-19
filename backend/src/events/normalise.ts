/**
 * Normalise provider findings into SecurityFinding:
 *  - Amazon Macie (GetFindings / EventBridge "Macie Finding")
 *  - Amazon GuardDuty (EventBridge "GuardDuty Finding")
 *  - AWS Security Hub ASFF (EventBridge "Security Hub Findings - Imported")
 * Provider severity is preserved; local triage priority is separate. Security Hub copies
 * of GuardDuty findings resolve to the GuardDuty identity so one underlying finding never
 * creates two investigations.
 */
import type { Detection, Provenance, SecurityFinding, Severity } from "../models";

export class InvalidFinding extends Error {}

type Raw = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const ts = (v: unknown): string => {
  const d = new Date(String(v));
  if (Number.isNaN(d.getTime())) throw new InvalidFinding(`invalid timestamp: ${String(v)}`);
  return d.toISOString();
};

function req<T>(fn: () => T, what: string): T {
  try {
    const v = fn();
    if (v === undefined || v === null) throw new Error(what);
    return v;
  } catch {
    throw new InvalidFinding(`missing required field: ${what}`);
  }
}

const pages = (occ: Raw | undefined) => [
  ...((occ?.pages as Raw[] | undefined) ?? []).map((p) => ({ page_number: Number(p.pageNumber), line_start: p.lineRange?.start ?? null, line_end: p.lineRange?.end ?? null })),
  ...((occ?.lineRanges as Raw[] | undefined) ?? []).map((l) => ({ page_number: 1, line_start: l.start ?? null, line_end: l.end ?? null })),
];

const MACIE_SEV: Record<string, Severity> = { Low: "low", Medium: "medium", High: "high" };
const MACIE_CAT: Record<string, Detection["category"]> = {
  PERSONAL_INFORMATION: "PERSONAL_INFORMATION",
  FINANCIAL_INFORMATION: "FINANCIAL",
  CREDENTIALS: "CREDENTIALS",
  CUSTOM_IDENTIFIER: "CUSTOM",
};

export function normaliseMacie(raw: Raw, orgId: string, provenance: Provenance): SecurityFinding {
  const id = String(req(() => raw.id, "id"));
  const type = String(req(() => raw.type, "type"));
  const sev = MACIE_SEV[String(req(() => raw.severity.description, "severity"))];
  const bucket = String(req(() => raw.resourcesAffected.s3Bucket.name, "resourcesAffected.s3Bucket"));
  const key = String(req(() => raw.resourcesAffected.s3Object.key, "resourcesAffected.s3Object"));
  const result: Raw = req(() => raw.classificationDetails.result, "classificationDetails.result");
  if (!id || !sev) throw new InvalidFinding("missing id or unrecognised severity");
  const prov: Provenance = provenance === "live_aws" && raw.sample === true ? "aws_sample" : provenance;
  const detections: Detection[] = [];
  for (const g of (result.sensitiveData as Raw[] | undefined) ?? [])
    for (const d of (g.detections as Raw[] | undefined) ?? [])
      detections.push({ type: String(d.type), category: MACIE_CAT[g.category] ?? "PERSONAL_INFORMATION", count: Number(d.count ?? 0), occurrences: pages(d.occurrences) });
  for (const d of (result.customDataIdentifiers?.detections as Raw[] | undefined) ?? [])
    detections.push({ type: `CUSTOM:${d.name}`, category: "CUSTOM", count: Number(d.count ?? 0), occurrences: pages(d.occurrences) });
  const parts = key.split("/"); // private layout: intake/<org>/<specimen>/<file>
  return {
    id: `fnd-macie-${id.slice(0, 24)}`,
    org_id: orgId,
    provider: "macie",
    provider_finding_id: id,
    type,
    title: String(raw.title ?? type),
    description: String(raw.description ?? ""),
    provider_severity: sev,
    triage_priority: "untriaged",
    workflow_status: "new",
    resource: { type: "AWS::S3::Object", identifier: `${bucket}/${key}`, region: String(raw.region ?? "") },
    specimen_id: parts.length >= 4 && parts[0] === "intake" ? parts[2]! : null,
    job_id: raw.classificationDetails?.jobId ?? null,
    investigation_id: null,
    detections,
    first_observed_at: ts(raw.createdAt ?? raw.updatedAt),
    last_observed_at: ts(raw.updatedAt ?? raw.createdAt),
    recommended_steps: [],
    provenance: prov,
  };
}

/** GuardDuty bands: 1.0-3.9 Low, 4.0-6.9 Medium, 7.0-8.9 High, 9.0-10.0 Critical. */
export const gdSeverity = (score: number): Severity => (score >= 9 ? "critical" : score >= 7 ? "high" : score >= 4 ? "medium" : "low");

export function normaliseGuardDuty(raw: Raw, orgId: string, provenance: Provenance): SecurityFinding {
  const id = String(req(() => raw.id, "id"));
  const type = String(req(() => raw.type, "type"));
  const score = Number(req(() => raw.severity, "severity"));
  if (Number.isNaN(score)) throw new InvalidFinding("invalid severity");
  const region = String(raw.region ?? "");
  const service: Raw = raw.service ?? {};
  const prov: Provenance = provenance === "live_aws" && service.additionalInfo?.sample === true ? "aws_sample" : provenance;
  let title = String(raw.title ?? type);
  if (prov === "aws_sample" && !title.startsWith("[SAMPLE]")) title = `[SAMPLE] ${title}`;
  const res: Raw = raw.resource ?? {};
  const bucket = (res.s3BucketDetails as Raw[] | undefined)?.[0]?.name;
  const user = res.accessKeyDetails?.userName;
  const resource = bucket
    ? { type: "AWS::S3::Bucket", identifier: String(bucket), region }
    : user
      ? { type: "AWS::IAM::Principal", identifier: String(user), region }
      : { type: `AWS::${res.resourceType ?? "Unknown"}`, identifier: String(res.resourceType ?? "Unknown"), region };
  return {
    id: `fnd-gd-${id.slice(0, 24)}`,
    org_id: orgId,
    provider: "guardduty",
    provider_finding_id: id,
    type,
    title,
    description: String(raw.description ?? ""),
    provider_severity: gdSeverity(score),
    triage_priority: "untriaged",
    workflow_status: service.archived ? "resolved" : "new",
    resource,
    specimen_id: null,
    job_id: null,
    investigation_id: null,
    detections: [],
    first_observed_at: ts(service.eventFirstSeen ?? raw.createdAt),
    last_observed_at: ts(service.eventLastSeen ?? raw.updatedAt),
    recommended_steps: [
      "Review the affected resource configuration",
      "Check CloudTrail for related API activity by the involved principal",
      "Confirm whether the activity was expected before taking any remediation",
    ],
    provenance: prov,
  };
}

const SH_SEV: Record<string, Severity> = { INFORMATIONAL: "informational", LOW: "low", MEDIUM: "medium", HIGH: "high", CRITICAL: "critical" };
const GD_ARN = /^arn:aws[\w-]*:guardduty:[\w-]+:\d{12}:detector\/[\w-]+\/finding\/([\w-]+)$/;

export function normaliseSecurityHub(raw: Raw, orgId: string, provenance: Provenance): SecurityFinding {
  const arn = String(req(() => raw.Id, "Id"));
  const title = String(req(() => raw.Title, "Title"));
  const sev = SH_SEV[String(req(() => raw.Severity.Label, "Severity.Label")).toUpperCase()];
  if (!sev) throw new InvalidFinding("unrecognised severity");
  const res: Raw = (raw.Resources as Raw[] | undefined)?.[0] ?? {};
  const first = ts(req(() => raw.FirstObservedAt ?? raw.CreatedAt, "CreatedAt"));
  const last = ts(req(() => raw.LastObservedAt ?? raw.UpdatedAt, "UpdatedAt"));
  const gd = GD_ARN.exec(arn);
  const fromGuardDuty = raw.ProductFields?.["aws/securityhub/ProductName"] === "GuardDuty" && gd;
  const prov: Provenance = provenance === "live_aws" && raw.Sample === true ? "aws_sample" : provenance;
  const wf = String(raw.Workflow?.Status ?? "NEW").toLowerCase();
  return {
    id: fromGuardDuty ? `fnd-gd-${gd![1]!.slice(0, 24)}` : `fnd-sh-${arn.replace(/[^A-Za-z0-9]/g, "").slice(-24)}`,
    org_id: orgId,
    provider: fromGuardDuty ? "guardduty" : "security_hub",
    provider_finding_id: fromGuardDuty ? gd![1]! : arn,
    type: String((raw.Types as string[] | undefined)?.[0] ?? "Unknown"),
    title,
    description: String(raw.Description ?? ""),
    provider_severity: sev,
    triage_priority: "untriaged",
    workflow_status: (["new", "notified", "suppressed", "resolved"].includes(wf) ? wf : "new") as SecurityFinding["workflow_status"],
    resource: { type: String(res.Type ?? "Unknown"), identifier: String(res.Id ?? "unknown"), region: String(res.Region ?? raw.Region ?? "") },
    specimen_id: null,
    job_id: null,
    investigation_id: null,
    detections: [],
    first_observed_at: first,
    last_observed_at: last,
    recommended_steps: raw.Remediation?.Recommendation?.Text ? [String(raw.Remediation.Recommendation.Text)] : [],
    provenance: prov,
  };
}
