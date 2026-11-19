/**
 * Persistence abstraction.
 *
 * - InMemoryStore: local synthetic mode and tests (seeded from fixtures.json).
 * - DynamoStore (dynamo.ts): deployed mode — single-table entities + a separate,
 *   append-only audit table whose IAM policy grants only PutItem/Query.
 */
import { z } from "zod";
import fixturesJson from "./fixtures.json";
import { fixtureReferral } from "../referrals/seed";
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

export interface Entity {
  id: string;
}

export interface Collection<T extends Entity> {
  get(id: string): Promise<T | undefined>;
  put(item: T): Promise<void>;
  /** All items for an organisation (or all items when the entity is not org-scoped). */
  listByOrg(orgId: string): Promise<T[]>;
}

export interface AuditLog {
  append(event: AuditEvent): Promise<void>;
  list(orgId: string): Promise<AuditEvent[]>;
}

/** Generic JSON blobs that are not part of the core domain (AI analyses, lab runs, FHIR bundles, uploads). */
export type Blob = Entity & { org_id: string } & Record<string, unknown>;

export interface Store {
  organisations: Collection<Organisation>;
  users: Collection<User>;
  specimens: Collection<Specimen>;
  jobs: Collection<ClassificationJob>;
  findings: Collection<SecurityFinding>;
  customIdentifiers: Collection<CustomIdentifier>;
  investigations: Collection<Investigation>;
  events: Collection<SecurityEvent>;
  evidence: Collection<EvidenceReference>;
  annotations: Collection<Annotation & { org_id?: string }>;
  grants: Collection<ReferralAccessGrant>;
  consents: Collection<ConsentRecord>;
  decisions: Collection<AuthorisationDecision>;
  reviews: Collection<ReviewDecision>;
  blobs: Collection<Blob>;
  audit: AuditLog;
  previews(specimenId: string): Promise<PreviewLine[] | undefined>;
}

// --------------------------------------------------------------------------- in-memory

type OrgScoped = Entity & { org_id?: string };

export class MemoryCollection<T extends OrgScoped> implements Collection<T> {
  readonly items = new Map<string, T>();
  constructor(private readonly orgOf: (t: T) => string | undefined = (t) => t.org_id) {}
  async get(id: string) {
    const v = this.items.get(id);
    return v ? structuredClone(v) : undefined;
  }
  async put(item: T) {
    this.items.set(item.id, structuredClone(item));
  }
  async listByOrg(orgId: string) {
    return [...this.items.values()].filter((t) => this.orgOf(t) === orgId).map((t) => structuredClone(t));
  }
  /** Test/lab helper: snapshot of every item. */
  all(): T[] {
    return [...this.items.values()].map((t) => structuredClone(t));
  }
}

export class MemoryAudit implements AuditLog {
  private readonly events: AuditEvent[] = [];
  async append(event: AuditEvent) {
    this.events.push(structuredClone(event));
  }
  async list(orgId: string) {
    return this.events.filter((e) => e.org_id === orgId).map((e) => structuredClone(e));
  }
  all(): AuditEvent[] {
    return this.events.map((e) => structuredClone(e));
  }
}

const Fixtures = z.object({
  organisations: z.array(Organisation),
  users: z.array(User),
  specimens: z.array(Specimen),
  jobs: z.array(ClassificationJob),
  findings: z.array(SecurityFinding),
  custom_identifiers: z.array(CustomIdentifier),
  investigations: z.array(Investigation),
  events: z.array(SecurityEvent),
  evidence: z.array(EvidenceReference),
  annotations: z.array(Annotation),
  grants: z.array(ReferralAccessGrant),
  consents: z.array(ConsentRecord),
  decisions: z.array(AuthorisationDecision),
  reviews: z.array(ReviewDecision),
  previews: z.record(z.string(), z.array(PreviewLine)),
});
export type Fixtures = z.infer<typeof Fixtures>;

export function loadFixtures(): Fixtures {
  return Fixtures.parse(fixturesJson);
}

export class InMemoryStore implements Store {
  organisations = new MemoryCollection<Organisation>((o) => o.id);
  users = new MemoryCollection<User>();
  specimens = new MemoryCollection<Specimen>();
  jobs = new MemoryCollection<ClassificationJob>();
  findings = new MemoryCollection<SecurityFinding>();
  customIdentifiers = new MemoryCollection<CustomIdentifier>();
  investigations = new MemoryCollection<Investigation>();
  events = new MemoryCollection<SecurityEvent>();
  evidence = new MemoryCollection<EvidenceReference>();
  annotations = new MemoryCollection<Annotation & { org_id?: string }>();
  grants = new MemoryCollection<ReferralAccessGrant>();
  consents = new MemoryCollection<ConsentRecord>();
  decisions = new MemoryCollection<AuthorisationDecision>();
  reviews = new MemoryCollection<ReviewDecision>();
  blobs = new MemoryCollection<Blob>();
  audit = new MemoryAudit();
  private readonly previewMap = new Map<string, PreviewLine[]>();

  static seeded(): InMemoryStore {
    const f = loadFixtures();
    const s = new InMemoryStore();
    const load = <T extends OrgScoped>(c: MemoryCollection<T>, items: T[]) => items.forEach((i) => c.items.set(i.id, structuredClone(i)));
    load(s.organisations, f.organisations);
    load(s.users, f.users);
    load(s.specimens, f.specimens);
    load(s.jobs, f.jobs);
    load(s.findings, f.findings);
    load(s.customIdentifiers, f.custom_identifiers);
    load(s.investigations, f.investigations);
    load(s.events, f.events);
    load(s.evidence, f.evidence);
    // Annotations inherit their specimen's organisation for scoping.
    const orgOfSpecimen = new Map(f.specimens.map((sp) => [sp.id, sp.org_id]));
    load(s.annotations, f.annotations.map((a) => ({ ...a, org_id: orgOfSpecimen.get(a.specimen_id) })));
    load(s.grants, f.grants);
    load(s.consents, f.consents);
    load(s.decisions, f.decisions);
    load(s.reviews, f.reviews);
    for (const [k, v] of Object.entries(f.previews)) s.previewMap.set(k, v);
    const ref = fixtureReferral();
    s.blobs.items.set(ref.id, ref);
    return s;
  }

  async previews(specimenId: string) {
    const v = this.previewMap.get(specimenId);
    return v ? structuredClone(v) : undefined;
  }
}
