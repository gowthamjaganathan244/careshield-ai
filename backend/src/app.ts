/** Application factory: wires settings, store, authoriser, adapters and routes. */
import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from "aws-lambda";
import { buildModel, type Model } from "./ai/bedrock";
import { createDynamoStore } from "./data/dynamo";
import { InMemoryStore, type Store } from "./data/store";
import { dispatch, Router, type AppDeps } from "./http/router";
import { Authoriser } from "./security/authz";
import { buildAdapters, syntheticAdapters, type Adapters } from "./services/adapters";
import { registerAI } from "./services/api/ai";
import { registerAudit } from "./services/api/audit";
import { registerReferrals } from "./services/api/referrals";
import { registerCore } from "./services/api/core";
import { registerDiscovery } from "./services/api/discovery";
import { registerDocuments } from "./services/api/documents";
import { registerEvidence } from "./services/api/evidence";
import { registerThreats } from "./services/api/threats";
import { registerGraph } from "./services/api/graph";
import { registerInvestigations } from "./services/api/investigations";
import { loadSettings, type Settings } from "./utils/config";

export function buildRouter(): Router {
  const r = new Router();
  registerCore(r);
  registerDocuments(r);
  registerInvestigations(r);
  registerGraph(r);
  registerDiscovery(r);
  registerEvidence(r);
  registerThreats(r);
  registerAI(r);
  registerReferrals(r);
  registerAudit(r);
  return r;
}

export interface App {
  deps: AppDeps;
  handle(event: APIGatewayProxyEventV2): Promise<APIGatewayProxyStructuredResultV2>;
}

export function createApp(opts: { settings: Settings; store?: Store; adapters?: Adapters; clock?: () => Date; model?: Model }): App {
  const store = opts.store ?? InMemoryStore.seeded();
  const deps: AppDeps = {
    settings: opts.settings,
    store,
    authz: new Authoriser(store, opts.clock),
    adapters: opts.adapters ?? syntheticAdapters(),
    model: opts.model ?? buildModel(opts.settings),
  };
  const router = buildRouter();
  return { deps, handle: (event) => dispatch(router, event, deps) };
}

export async function createAppFromEnv(): Promise<App> {
  const settings = loadSettings();
  const store =
    settings.dataMode === "aws"
      ? createDynamoStore({ region: settings.region, table: settings.tableName!, auditTable: settings.auditTableName! })
      : InMemoryStore.seeded();
  return createApp({ settings, store, adapters: await buildAdapters(settings) });
}
