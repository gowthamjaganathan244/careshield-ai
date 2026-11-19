/**
 * Amazon Bedrock Converse adapter with Guardrails and safe error mapping.
 * The model / inference profile and guardrail are configuration — never hard-coded.
 * Verify Sydney availability and data-residency routing (e.g. an Australian-geography
 * inference profile) before enabling.
 */
import { BedrockRuntimeClient, ConverseCommand, type ContentBlock, type Message, type Tool } from "@aws-sdk/client-bedrock-runtime";
import type { Settings } from "../utils/config";
import { SetupRequired } from "../utils/errors";

export type FailureKind = "throttled" | "timeout" | "unavailable" | "access_denied" | "guardrail_error" | "invalid_request";

export class AIServiceError extends Error {
  constructor(
    public readonly kind: FailureKind,
    message: string,
  ) {
    super(message);
  }
}

export interface ConverseResult {
  content: ContentBlock[];
  stopReason: string;
  inputTokens: number | null;
  outputTokens: number | null;
  guardrailAction: "INTERVENED" | "NONE" | null;
  modelId: string | null;
}

export const textOf = (r: ConverseResult) => r.content.map((b) => ("text" in b && b.text ? b.text : "")).join("");
export const toolUsesOf = (r: ConverseResult) => r.content.flatMap((b) => ("toolUse" in b && b.toolUse ? [b.toolUse] : []));

export interface Model {
  readonly live: boolean;
  readonly name: string;
  converse(system: string, messages: Message[], tools: Tool[]): Promise<ConverseResult>;
}

const ERRORS: Record<string, FailureKind> = {
  ThrottlingException: "throttled",
  ModelTimeoutException: "timeout",
  ServiceUnavailableException: "unavailable",
  InternalServerException: "unavailable",
  ModelNotReadyException: "unavailable",
  ModelErrorException: "unavailable",
  AccessDeniedException: "access_denied",
  ResourceNotFoundException: "access_denied",
  ValidationException: "invalid_request",
};

export class BedrockModel implements Model {
  readonly live = true;
  readonly name: string;
  private readonly client: BedrockRuntimeClient;
  constructor(
    private readonly settings: Settings,
    client?: BedrockRuntimeClient,
  ) {
    if (!settings.bedrockModelId) throw new SetupRequired("Amazon Bedrock (BEDROCK_MODEL_ID not configured)");
    this.name = `bedrock:${settings.bedrockModelId}`;
    this.client = client ?? new BedrockRuntimeClient({ region: settings.region, maxAttempts: 3, retryMode: "adaptive" });
  }

  async converse(system: string, messages: Message[], tools: Tool[]): Promise<ConverseResult> {
    const s = this.settings;
    try {
      const r = await this.client.send(
        new ConverseCommand({
          modelId: s.bedrockModelId!,
          system: [{ text: system }],
          messages,
          inferenceConfig: { maxTokens: 1200, temperature: 0 },
          ...(tools.length ? { toolConfig: { tools } } : {}),
          ...(s.bedrockGuardrailId
            ? { guardrailConfig: { guardrailIdentifier: s.bedrockGuardrailId, guardrailVersion: s.bedrockGuardrailVersion ?? "DRAFT", trace: "enabled" } }
            : {}),
        }),
        // 25 s: below the 30 s API Gateway HTTP API integration limit.
        { abortSignal: AbortSignal.timeout(25_000) },
      );
      return {
        content: r.output?.message?.content ?? [],
        stopReason: String(r.stopReason),
        inputTokens: r.usage?.inputTokens ?? null,
        outputTokens: r.usage?.outputTokens ?? null,
        guardrailAction: r.stopReason === "guardrail_intervened" ? "INTERVENED" : s.bedrockGuardrailId ? "NONE" : null,
        modelId: s.bedrockModelId,
      };
    } catch (e) {
      const name = (e as Error).name;
      if (name === "TimeoutError" || name === "AbortError") throw new AIServiceError("timeout", "The AI service timed out");
      throw new AIServiceError(ERRORS[name] ?? "unavailable", `AI service error: ${name}`);
    }
  }
}

export class UnavailableModel implements Model {
  readonly live = false;
  readonly name = "unavailable";
  converse(): Promise<ConverseResult> {
    throw new SetupRequired("Amazon Bedrock");
  }
}

export function buildModel(settings: Settings): Model {
  return settings.dataMode === "synthetic" || !settings.bedrockModelId ? new UnavailableModel() : new BedrockModel(settings);
}
