import { createApp, type App } from "../src/app";
import { InMemoryStore } from "../src/data/store";
import type { Model } from "../src/ai/bedrock";
import type { Adapters } from "../src/services/adapters";
import { validateSettings, type Settings } from "../src/utils/config";
import { apiEvent } from "../src/local/event";

export function settings(overrides: Partial<Settings> = {}): Settings {
  return validateSettings({
    dataMode: "synthetic", authMode: "demo", region: "ap-southeast-2", environment: "test",
    allowedOrigins: ["http://localhost:3000"], intakeBucket: null, tableName: null, auditTableName: null, kmsKeyArn: null,
    bedrockModelId: null, bedrockGuardrailId: null, bedrockGuardrailVersion: null, incidentStateMachineArn: null,
    verifiedPermissionsPolicyStoreId: null, maxUploadBytes: 10 * 1024 * 1024, ...overrides,
  });
}

export interface TestResponse {
  status: number;
  headers: Record<string, string>;
  json: any; // eslint-disable-line @typescript-eslint/no-explicit-any
  text: string;
}

export class TestClient {
  readonly store: InMemoryStore;
  readonly app: App;
  constructor(opts: { store?: InMemoryStore; adapters?: Adapters; clock?: () => Date; settings?: Partial<Settings>; model?: Model } = {}) {
    this.store = opts.store ?? InMemoryStore.seeded();
    this.app = createApp({ settings: settings(opts.settings), store: this.store, adapters: opts.adapters, clock: opts.clock, model: opts.model });
  }
  async request(method: string, url: string, opts: { user?: string; headers?: Record<string, string>; json?: unknown; body?: string | Buffer } = {}): Promise<TestResponse> {
    const headers: Record<string, string> = { ...(opts.headers ?? {}) };
    if (opts.user) headers["x-careshield-demo-user"] = opts.user;
    let body = opts.body;
    if (opts.json !== undefined) {
      body = JSON.stringify(opts.json);
      headers["content-type"] ??= "application/json";
    }
    const r = await this.app.handle(apiEvent(method, url, { headers, body }));
    const text = r.body ?? "";
    return { status: r.statusCode ?? 0, headers: (r.headers ?? {}) as Record<string, string>, text, json: text ? JSON.parse(text) : null };
  }
  get = (url: string, user?: string, headers?: Record<string, string>) => this.request("GET", url, { user, headers });
  post = (url: string, user: string | undefined, json?: unknown) => this.request("POST", url, { user, json });
  patch = (url: string, user: string | undefined, json?: unknown) => this.request("PATCH", url, { user, json });
}
