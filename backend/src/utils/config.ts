/** Runtime configuration read once from environment variables. */
export type DataMode = "synthetic" | "aws";
export type AuthMode = "demo" | "cognito";

export class ConfigError extends Error {}

export interface Settings {
  dataMode: DataMode;
  authMode: AuthMode;
  region: string;
  environment: string;
  allowedOrigins: string[];
  intakeBucket: string | null;
  tableName: string | null;
  auditTableName: string | null;
  kmsKeyArn: string | null;
  bedrockModelId: string | null;
  bedrockGuardrailId: string | null;
  bedrockGuardrailVersion: string | null;
  incidentStateMachineArn: string | null;
  verifiedPermissionsPolicyStoreId: string | null;
  maxUploadBytes: number;
}

function oneOf<T extends string>(name: string, fallback: T, allowed: readonly T[], env: NodeJS.ProcessEnv): T {
  const v = (env[name] ?? fallback) as T;
  if (!allowed.includes(v)) throw new ConfigError(`${name} must be one of ${allowed.join(", ")}`);
  return v;
}

export function validateSettings(s: Settings): Settings {
  // Demo identities are a local synthetic-development convenience only.
  if (s.authMode === "demo" && s.dataMode !== "synthetic") throw new ConfigError("AUTH_MODE=demo is only permitted when DATA_MODE=synthetic");
  if (s.dataMode === "aws") {
    const missing = (["intakeBucket", "tableName", "auditTableName"] as const).filter((k) => !s[k]);
    if (missing.length) throw new ConfigError(`DATA_MODE=aws requires: ${missing.join(", ")}`);
  }
  return s;
}

export function loadSettings(env: NodeJS.ProcessEnv = process.env): Settings {
  return validateSettings({
    dataMode: oneOf("DATA_MODE", "synthetic", ["synthetic", "aws"] as const, env),
    authMode: oneOf("AUTH_MODE", "demo", ["demo", "cognito"] as const, env),
    region: env.AWS_REGION ?? "ap-southeast-2",
    environment: env.CARESHIELD_ENV ?? "local",
    allowedOrigins: (env.ALLOWED_ORIGINS ?? "http://localhost:3000,http://127.0.0.1:3000,http://127.0.0.1:4317")
      .split(",")
      .map((o) => o.trim())
      .filter(Boolean),
    intakeBucket: env.INTAKE_BUCKET ?? null,
    tableName: env.TABLE_NAME ?? null,
    auditTableName: env.AUDIT_TABLE_NAME ?? null,
    kmsKeyArn: env.KMS_KEY_ARN ?? null,
    bedrockModelId: env.BEDROCK_MODEL_ID ?? null,
    bedrockGuardrailId: env.BEDROCK_GUARDRAIL_ID ?? null,
    bedrockGuardrailVersion: env.BEDROCK_GUARDRAIL_VERSION ?? null,
    incidentStateMachineArn: env.INCIDENT_STATE_MACHINE_ARN ?? null,
    verifiedPermissionsPolicyStoreId: env.VP_POLICY_STORE_ID ?? null,
    maxUploadBytes: Number(env.MAX_UPLOAD_BYTES ?? 10 * 1024 * 1024),
  });
}
