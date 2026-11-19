/**
 * DynamoDB persistence (deployed mode).
 *
 * Entity table (single-table):
 *   PK  = "<TYPE>#<id>"            SK = "v0"
 *   GSI1PK = "ORG#<org_id>#<TYPE>"  GSI1SK = "<id>"
 *   data = the validated entity
 *
 * Audit table (separate): PK = "ORG#<org_id>", SK = "<timestamp>#<id>".
 * Writes use attribute_not_exists(PK) so an event can never be overwritten, and
 * the Lambda role is granted only PutItem + Query on this table (see template.yaml).
 */
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, GetCommand, PutCommand, QueryCommand } from "@aws-sdk/lib-dynamodb";
import type { ZodType } from "zod";
import {
  Annotation,
  AuditEvent,
  AuthorisationDecision,
  ClassificationJob,
  ConsentRecord,
  CustomIdentifier,
  EvidenceReference,
  Investigation,
  Organisation,
  PreviewLine,
  ReferralAccessGrant,
  ReviewDecision,
  SecurityEvent,
  SecurityFinding,
  Specimen,
  User,
} from "../models";
import type { AuditLog, Blob, Collection, Entity, Store } from "./store";
import { z } from "zod";

export class DynamoCollection<T extends Entity & { org_id?: string }> implements Collection<T> {
  constructor(
    private readonly doc: DynamoDBDocumentClient,
    private readonly table: string,
    private readonly type: string,
    private readonly schema: ZodType<T>,
    private readonly orgOf: (t: T) => string | undefined = (t) => t.org_id,
  ) {}

  async get(id: string): Promise<T | undefined> {
    const r = await this.doc.send(new GetCommand({ TableName: this.table, Key: { PK: `${this.type}#${id}`, SK: "v0" } }));
    return r.Item ? this.schema.parse(r.Item.data) : undefined;
  }

  async put(item: T): Promise<void> {
    const data = this.schema.parse(item);
    const org = this.orgOf(data) ?? "GLOBAL";
    await this.doc.send(
      new PutCommand({
        TableName: this.table,
        Item: { PK: `${this.type}#${item.id}`, SK: "v0", type: this.type, GSI1PK: `ORG#${org}#${this.type}`, GSI1SK: item.id, data },
      }),
    );
  }

  async listByOrg(orgId: string): Promise<T[]> {
    const out: T[] = [];
    let start: Record<string, unknown> | undefined;
    do {
      const r = await this.doc.send(
        new QueryCommand({
          TableName: this.table,
          IndexName: "GSI1",
          KeyConditionExpression: "GSI1PK = :pk",
          ExpressionAttributeValues: { ":pk": `ORG#${orgId}#${this.type}` },
          ExclusiveStartKey: start,
        }),
      );
      for (const item of r.Items ?? []) out.push(this.schema.parse(item.data));
      start = r.LastEvaluatedKey;
    } while (start);
    return out;
  }
}

export class DynamoAudit implements AuditLog {
  constructor(
    private readonly doc: DynamoDBDocumentClient,
    private readonly table: string,
  ) {}

  async append(event: AuditEvent): Promise<void> {
    const data = AuditEvent.parse(event);
    await this.doc.send(
      new PutCommand({
        TableName: this.table,
        Item: { PK: `ORG#${data.org_id}`, SK: `${data.timestamp}#${data.id}`, data },
        ConditionExpression: "attribute_not_exists(PK)",
      }),
    );
  }

  async list(orgId: string): Promise<AuditEvent[]> {
    const out: AuditEvent[] = [];
    let start: Record<string, unknown> | undefined;
    do {
      const r = await this.doc.send(
        new QueryCommand({
          TableName: this.table,
          KeyConditionExpression: "PK = :pk",
          ExpressionAttributeValues: { ":pk": `ORG#${orgId}` },
          ExclusiveStartKey: start,
        }),
      );
      for (const item of r.Items ?? []) out.push(AuditEvent.parse(item.data));
      start = r.LastEvaluatedKey;
    } while (start);
    return out;
  }
}

const BlobSchema = z.looseObject({ id: z.string(), org_id: z.string() }) as unknown as ZodType<Blob>;
const AnnotationScoped = Annotation.extend({ org_id: z.string().optional() });

export function createDynamoStore(opts: { region: string; table: string; auditTable: string; client?: DynamoDBClient }): Store {
  const doc = DynamoDBDocumentClient.from(opts.client ?? new DynamoDBClient({ region: opts.region }), {
    marshallOptions: { removeUndefinedValues: true },
  });
  const c = <T extends Entity & { org_id?: string }>(type: string, schema: ZodType<T>, orgOf?: (t: T) => string | undefined) =>
    new DynamoCollection<T>(doc, opts.table, type, schema, orgOf);
  const previews = c("PREVIEW", z.object({ id: z.string(), org_id: z.string(), lines: z.array(PreviewLine) }));
  return {
    organisations: c("ORG", Organisation, (o) => o.id),
    users: c("USER", User),
    specimens: c("SPECIMEN", Specimen),
    jobs: c("JOB", ClassificationJob),
    findings: c("FINDING", SecurityFinding),
    customIdentifiers: c("CUSTOMID", CustomIdentifier),
    investigations: c("CASE", Investigation),
    events: c("EVENT", SecurityEvent),
    evidence: c("EVIDENCE", EvidenceReference),
    annotations: c("ANNOTATION", AnnotationScoped),
    grants: c("GRANT", ReferralAccessGrant),
    consents: c("CONSENT", ConsentRecord),
    decisions: c("DECISION", AuthorisationDecision),
    reviews: c("REVIEW", ReviewDecision),
    blobs: c("BLOB", BlobSchema),
    audit: new DynamoAudit(doc, opts.auditTable),
    previews: async (specimenId) => (await previews.get(specimenId))?.lines,
  };
}
