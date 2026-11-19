/**
 * AWS service adapters (SDK v3) with explicit unavailable states.
 * Synthetic mode never pretends to call AWS: storage is a clearly labelled
 * in-memory "local intake (not S3)" and other services raise SetupRequired.
 */
import { CloudTrailClient, DescribeTrailsCommand, GetEventSelectorsCommand } from "@aws-sdk/client-cloudtrail";
import { CreateSampleFindingsCommand, GuardDutyClient, ListDetectorsCommand } from "@aws-sdk/client-guardduty";
import {
  CreateClassificationJobCommand,
  DescribeClassificationJobCommand,
  GetFindingsCommand,
  ListFindingsCommand,
  Macie2Client,
  TestCustomDataIdentifierCommand,
} from "@aws-sdk/client-macie2";
import {
  GetBucketEncryptionCommand,
  GetBucketPolicyStatusCommand,
  GetBucketVersioningCommand,
  GetObjectCommand,
  GetPublicAccessBlockCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { createPresignedPost } from "@aws-sdk/s3-presigned-post";
import { GetCallerIdentityCommand, STSClient } from "@aws-sdk/client-sts";
import type { Settings } from "../utils/config";
import { ApiError, SetupRequired } from "../utils/errors";

// --------------------------------------------------------------------------- shared types

export interface UploadTarget {
  method: "POST" | "PUT";
  url: string;
  fields: Record<string, string>;
  expires_at: string;
  mode: "s3_presigned_post" | "local_intake";
}

export interface ObjectInfo {
  size_bytes: number;
  content_type: string | null;
  sse_algorithm: string | null;
  kms_key_id: string | null;
  version_id: string | null;
}

export interface PostureCheck {
  key: string;
  label: string;
  status: "passed" | "failed" | "not_evaluated" | "error";
  detail: string;
}

export interface Storage {
  readonly bucket: string;
  readonly live: boolean;
  uploadTarget(key: string, contentType: string, maxBytes: number, uploadId: string, apiBase: string): Promise<UploadTarget>;
  head(key: string): Promise<ObjectInfo | null>;
  read(key: string, bytes: number): Promise<Uint8Array>;
  putObject(key: string, body: Uint8Array, contentType: string): Promise<{ sse_algorithm: string | null; kms_key_id: string | null }>;
  posture(bucket: string): Promise<PostureCheck[]>;
}

// --------------------------------------------------------------------------- S3

const errName = (e: unknown) => (e as { name?: string; Code?: string })?.name ?? (e as { Code?: string })?.Code ?? "Error";

export async function s3Posture(s3: S3Client, bucket: string): Promise<PostureCheck[]> {
  const checks: PostureCheck[] = [];
  const run = async (key: string, label: string, fn: () => Promise<[PostureCheck["status"], string]>) => {
    try {
      const [status, detail] = await fn();
      checks.push({ key, label, status, detail });
    } catch (e) {
      const code = errName(e);
      if (code === "AccessDenied" || code === "AccessDeniedException") checks.push({ key, label, status: "not_evaluated", detail: "Insufficient permission to read" });
      else if (code === "NoSuchPublicAccessBlockConfiguration" || code === "ServerSideEncryptionConfigurationNotFoundError")
        checks.push({ key, label, status: "failed", detail: `Not configured (${code})` });
      else checks.push({ key, label, status: "error", detail: code });
    }
  };
  await run("s3_public_access_block", "S3 Block Public Access (bucket)", async () => {
    const c = (await s3.send(new GetPublicAccessBlockCommand({ Bucket: bucket }))).PublicAccessBlockConfiguration ?? {};
    const ok = Boolean(c.BlockPublicAcls && c.IgnorePublicAcls && c.BlockPublicPolicy && c.RestrictPublicBuckets);
    return [ok ? "passed" : "failed", Object.entries(c).map(([k, v]) => `${k}=${v}`).join(", ")];
  });
  await run("s3_default_encryption", "Default encryption is SSE-KMS", async () => {
    const r = await s3.send(new GetBucketEncryptionCommand({ Bucket: bucket }));
    const d = r.ServerSideEncryptionConfiguration?.Rules?.[0]?.ApplyServerSideEncryptionByDefault;
    return [d?.SSEAlgorithm === "aws:kms" ? "passed" : "failed", `${d?.SSEAlgorithm} key=${d?.KMSMasterKeyID ?? "default"}`];
  });
  await run("s3_versioning", "Object versioning", async () => {
    const v = (await s3.send(new GetBucketVersioningCommand({ Bucket: bucket }))).Status ?? "Disabled";
    return [v === "Enabled" ? "passed" : "failed", `Versioning ${v}`];
  });
  await run("s3_policy_not_public", "Bucket policy not public", async () => {
    const pub = (await s3.send(new GetBucketPolicyStatusCommand({ Bucket: bucket }))).PolicyStatus?.IsPublic;
    return [pub ? "failed" : "passed", pub ? "Bucket policy is public" : "Bucket policy is not public"];
  });
  return checks;
}

export class S3Storage implements Storage {
  readonly live = true;
  readonly bucket: string;
  private readonly s3: S3Client;
  constructor(
    private readonly settings: Settings,
    client?: S3Client,
  ) {
    if (!settings.intakeBucket) throw new Error("INTAKE_BUCKET required");
    this.bucket = settings.intakeBucket;
    this.s3 = client ?? new S3Client({ region: settings.region });
  }

  async uploadTarget(key: string, contentType: string, maxBytes: number): Promise<UploadTarget> {
    const Expires = 300;
    const fields: Record<string, string> = { "Content-Type": contentType, "x-amz-server-side-encryption": "aws:kms" };
    const conditions: NonNullable<Parameters<typeof createPresignedPost>[1]["Conditions"]> = [
      { bucket: this.bucket },
      ["eq", "$key", key],
      ["eq", "$Content-Type", contentType],
      ["content-length-range", 1, maxBytes],
      { "x-amz-server-side-encryption": "aws:kms" },
    ];
    if (this.settings.kmsKeyArn) {
      fields["x-amz-server-side-encryption-aws-kms-key-id"] = this.settings.kmsKeyArn;
      conditions.push({ "x-amz-server-side-encryption-aws-kms-key-id": this.settings.kmsKeyArn });
    }
    // SigV4 presigned POST — the browser never receives AWS credentials.
    const post = await createPresignedPost(this.s3, { Bucket: this.bucket, Key: key, Fields: fields, Conditions: conditions, Expires });
    return { method: "POST", url: post.url, fields: post.fields, expires_at: new Date(Date.now() + Expires * 1000).toISOString(), mode: "s3_presigned_post" };
  }

  async head(key: string): Promise<ObjectInfo | null> {
    try {
      const r = await this.s3.send(new HeadObjectCommand({ Bucket: this.bucket, Key: key }));
      return {
        size_bytes: Number(r.ContentLength ?? 0),
        content_type: r.ContentType ?? null,
        sse_algorithm: r.ServerSideEncryption ?? null,
        kms_key_id: r.SSEKMSKeyId ?? null,
        version_id: r.VersionId ?? null,
      };
    } catch (e) {
      if (["NotFound", "NoSuchKey", "404"].includes(errName(e))) return null;
      throw e;
    }
  }

  async read(key: string, bytes: number): Promise<Uint8Array> {
    const r = await this.s3.send(new GetObjectCommand({ Bucket: this.bucket, Key: key, Range: `bytes=0-${bytes - 1}` }));
    return (await r.Body?.transformToByteArray()) ?? new Uint8Array();
  }

  async putObject(key: string, body: Uint8Array, contentType: string) {
    const r = await this.s3.send(
      new PutObjectCommand({
        Bucket: this.bucket, Key: key, Body: body, ContentType: contentType, ServerSideEncryption: "aws:kms",
        ...(this.settings.kmsKeyArn ? { SSEKMSKeyId: this.settings.kmsKeyArn } : {}), BucketKeyEnabled: true,
      }),
    );
    return { sse_algorithm: r.ServerSideEncryption ?? null, kms_key_id: r.SSEKMSKeyId ?? null };
  }

  posture(bucket: string) {
    return s3Posture(this.s3, bucket);
  }
}

/** In-memory intake for synthetic mode. Labelled as *not* S3 wherever it surfaces. */
export class LocalIntake implements Storage {
  readonly bucket = "local-intake (not S3)";
  readonly objects = new Map<string, { body: Uint8Array; contentType: string }>();
  constructor(public readonly live = false) {}

  async uploadTarget(_key: string, _ct: string, _max: number, uploadId: string, apiBase: string): Promise<UploadTarget> {
    return { method: "PUT", url: `${apiBase}/api/local-intake/${uploadId}`, fields: {}, expires_at: new Date(Date.now() + 300_000).toISOString(), mode: "local_intake" };
  }
  put(key: string, body: Uint8Array, contentType: string) {
    this.objects.set(key, { body, contentType });
  }
  async putObject(key: string, body: Uint8Array, contentType: string) {
    this.put(key, body, contentType);
    return { sse_algorithm: null, kms_key_id: null };
  }
  async head(key: string): Promise<ObjectInfo | null> {
    const o = this.objects.get(key);
    return o ? { size_bytes: o.body.length, content_type: o.contentType, sse_algorithm: null, kms_key_id: null, version_id: null } : null;
  }
  async read(key: string, bytes: number) {
    return (this.objects.get(key)?.body ?? new Uint8Array()).slice(0, bytes);
  }
  async posture(_bucket: string): Promise<PostureCheck[]> {
    return [];
  }
}

// --------------------------------------------------------------------------- Macie

export interface MacieJobStatus {
  provider_job_id: string;
  status: string; // RUNNING | PAUSED | CANCELLED | COMPLETE | IDLE | USER_PAUSED
  last_run_error: string | null;
}

export interface Macie {
  readonly live: boolean;
  createJob(i: { name: string; bucket: string; prefixes: string[]; customIdentifierIds: string[]; clientToken: string }): Promise<string>;
  describeJob(jobId: string): Promise<MacieJobStatus>;
  findingsForJob(jobId: string): Promise<Record<string, unknown>[]>;
  testCustomIdentifier(i: { regex: string; keywords: string[]; maxDistance: number; sample: string }): Promise<number>;
}

export class MacieAdapter implements Macie {
  readonly live = true;
  private readonly macie: Macie2Client;
  constructor(
    settings: Settings,
    private readonly accountId: string,
    client?: Macie2Client,
  ) {
    this.macie = client ?? new Macie2Client({ region: settings.region });
  }

  async createJob({ name, bucket, prefixes, customIdentifierIds, clientToken }: Parameters<Macie["createJob"]>[0]) {
    const r = await this.macie.send(
      new CreateClassificationJobCommand({
        jobType: "ONE_TIME",
        name: name.slice(0, 500),
        clientToken,
        samplingPercentage: 100,
        managedDataIdentifierSelector: "RECOMMENDED",
        customDataIdentifierIds: customIdentifierIds,
        s3JobDefinition: {
          bucketDefinitions: [{ accountId: this.accountId, buckets: [bucket] }],
          scoping: { includes: { and: [{ simpleScopeTerm: { comparator: "STARTS_WITH", key: "OBJECT_KEY", values: prefixes.slice(0, 50) } }] } },
        },
        tags: { project: "careshield-ai", data: "synthetic" },
      }),
    );
    return String(r.jobId);
  }

  async describeJob(jobId: string): Promise<MacieJobStatus> {
    const r = await this.macie.send(new DescribeClassificationJobCommand({ jobId }));
    return { provider_job_id: jobId, status: String(r.jobStatus ?? "IDLE"), last_run_error: r.lastRunErrorStatus?.code ?? null };
  }

  async findingsForJob(jobId: string) {
    const ids: string[] = [];
    let nextToken: string | undefined;
    do {
      const page = await this.macie.send(
        new ListFindingsCommand({ findingCriteria: { criterion: { "classificationDetails.jobId": { eq: [jobId] } } }, maxResults: 50, nextToken }),
      );
      ids.push(...(page.findingIds ?? []));
      nextToken = page.nextToken;
    } while (nextToken);
    const out: Record<string, unknown>[] = [];
    for (let i = 0; i < ids.length; i += 50) {
      const r = await this.macie.send(new GetFindingsCommand({ findingIds: ids.slice(i, i + 50) }));
      out.push(...((r.findings ?? []) as unknown as Record<string, unknown>[]));
    }
    return out;
  }

  async testCustomIdentifier({ regex, keywords, maxDistance, sample }: Parameters<Macie["testCustomIdentifier"]>[0]) {
    const r = await this.macie.send(new TestCustomDataIdentifierCommand({ regex, keywords, maximumMatchDistance: maxDistance, sampleText: sample }));
    return Number(r.matchCount ?? 0);
  }
}

export class UnavailableMacie implements Macie {
  readonly live = false;
  createJob(): Promise<string> {
    throw new SetupRequired("Amazon Macie");
  }
  describeJob(): Promise<MacieJobStatus> {
    throw new SetupRequired("Amazon Macie");
  }
  findingsForJob(): Promise<Record<string, unknown>[]> {
    throw new SetupRequired("Amazon Macie");
  }
  testCustomIdentifier(): Promise<number> {
    throw new SetupRequired("Amazon Macie");
  }
}

// --------------------------------------------------------------------------- GuardDuty & CloudTrail

export const SAMPLE_FINDING_TYPES = [
  "Policy:S3/BucketBlockPublicAccessDisabled",
  "Discovery:S3/AnomalousBehavior",
  "UnauthorizedAccess:IAMUser/InstanceCredentialExfiltration.OutsideAWS",
];

export interface GuardDuty {
  readonly live: boolean;
  createSampleFindings(types: string[]): Promise<string>;
}

export class GuardDutyAdapter implements GuardDuty {
  readonly live = true;
  private readonly gd: GuardDutyClient;
  constructor(settings: Settings, client?: GuardDutyClient) {
    this.gd = client ?? new GuardDutyClient({ region: settings.region });
  }
  async createSampleFindings(types: string[]) {
    const detectors = (await this.gd.send(new ListDetectorsCommand({}))).DetectorIds ?? [];
    if (!detectors[0]) throw new ApiError(409, "guardduty_disabled", "GuardDuty has no detector in this Region");
    await this.gd.send(new CreateSampleFindingsCommand({ DetectorId: detectors[0], FindingTypes: types }));
    return detectors[0];
  }
}

export class UnavailableGuardDuty implements GuardDuty {
  readonly live = false;
  createSampleFindings(): Promise<string> {
    throw new SetupRequired("Amazon GuardDuty");
  }
}

export interface CloudTrail {
  readonly live: boolean;
  dataEventChecks(bucket: string): Promise<PostureCheck[]>;
}

export class CloudTrailAdapter implements CloudTrail {
  readonly live = true;
  private readonly ct: CloudTrailClient;
  constructor(settings: Settings, client?: CloudTrailClient) {
    this.ct = client ?? new CloudTrailClient({ region: settings.region });
  }
  async dataEventChecks(bucket: string): Promise<PostureCheck[]> {
    const trails = (await this.ct.send(new DescribeTrailsCommand({ includeShadowTrails: false }))).trailList ?? [];
    if (!trails.length) return [{ key: "cloudtrail_trail", label: "CloudTrail trail exists", status: "failed", detail: "No trail in this Region" }];
    let covered = false;
    for (const t of trails) {
      const sel = await this.ct.send(new GetEventSelectorsCommand({ TrailName: t.TrailARN }));
      const blob = JSON.stringify(sel.AdvancedEventSelectors ?? sel.EventSelectors ?? "");
      if (blob.includes("AWS::S3::Object") && (blob.includes(bucket) || blob.includes("arn:aws:s3"))) covered = true;
    }
    return [
      { key: "cloudtrail_trail", label: "CloudTrail trail exists", status: "passed", detail: trails.map((t) => t.Name).join(", ") },
      {
        key: "cloudtrail_s3_data_events",
        label: "S3 object-level data events for intake bucket",
        status: covered ? "passed" : "failed",
        detail: covered ? "Data event selector covers S3 objects" : "No S3 object data-event selector found",
      },
    ];
  }
}

export class UnavailableCloudTrail implements CloudTrail {
  readonly live = false;
  async dataEventChecks(): Promise<PostureCheck[]> {
    return [];
  }
}

// --------------------------------------------------------------------------- wiring

export interface Adapters {
  storage: Storage;
  macie: Macie;
  guardduty: GuardDuty;
  cloudtrail: CloudTrail;
}

export function syntheticAdapters(): Adapters {
  return { storage: new LocalIntake(), macie: new UnavailableMacie(), guardduty: new UnavailableGuardDuty(), cloudtrail: new UnavailableCloudTrail() };
}

export async function buildAdapters(settings: Settings): Promise<Adapters> {
  if (settings.dataMode === "synthetic") return syntheticAdapters();
  const account = (await new STSClient({ region: settings.region }).send(new GetCallerIdentityCommand({}))).Account ?? "";
  return {
    storage: new S3Storage(settings),
    macie: new MacieAdapter(settings, account),
    guardduty: new GuardDutyAdapter(settings),
    cloudtrail: new CloudTrailAdapter(settings),
  };
}
