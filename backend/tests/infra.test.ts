/** Policy-as-code checks on the AWS SAM template (no AWS access required). */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parse, type Tags } from "yaml";

const CFN_TAGS = ["Ref", "GetAtt", "Sub", "If", "Equals", "Not", "Join", "Select", "Split", "And", "Or", "FindInMap", "GetAZs", "ImportValue", "Condition", "Base64", "Cidr"];
const customTags: Tags = CFN_TAGS.flatMap((t) => [
  { tag: `!${t}`, resolve: (v: unknown) => ({ [`Fn::${t}`]: v }) },
  { tag: `!${t}`, collection: "seq" as const, resolve: (v: unknown) => ({ [`Fn::${t}`]: v }) },
  { tag: `!${t}`, collection: "map" as const, resolve: (v: unknown) => ({ [`Fn::${t}`]: v }) },
]);
const raw = readFileSync(join(__dirname, "..", "..", "infra", "template.yaml"), "utf8");
const tpl = parse(raw, { customTags }) as { Parameters: Record<string, any>; Resources: Record<string, any>; Globals: any };
const R = tpl.Resources;
const ofType = (t: string) => Object.entries(R).filter(([, r]) => r.Type === t);

describe("SAM template security posture", () => {
  it("uses only AWS-native IaC (no Terraform) and Node.js 22 Lambdas", () => {
    expect(raw).not.toMatch(/terraform/i);
    expect(tpl.Globals.Function.Runtime).toBe("nodejs22.x");
    for (const [, f] of ofType("AWS::Serverless::Function")) expect(f.Properties.Runtime ?? tpl.Globals.Function.Runtime).toMatch(/^nodejs22/);
  });

  it("blocks public access and encrypts every bucket", () => {
    const buckets = ofType("AWS::S3::Bucket");
    expect(buckets.length).toBeGreaterThanOrEqual(3);
    for (const [name, b] of buckets) {
      expect(b.Properties.PublicAccessBlockConfiguration, name).toEqual({ BlockPublicAcls: true, BlockPublicPolicy: true, IgnorePublicAcls: true, RestrictPublicBuckets: true });
      expect(b.Properties.BucketEncryption, name).toBeDefined();
    }
    expect(R.IntakeBucket.Properties.BucketEncryption.ServerSideEncryptionConfiguration[0].ServerSideEncryptionByDefault.SSEAlgorithm).toBe("aws:kms");
  });

  it("denies insecure transport and unencrypted uploads on the intake bucket", () => {
    const st = R.IntakeBucketPolicy.Properties.PolicyDocument.Statement;
    expect(st.find((s: any) => s.Sid === "DenyInsecureTransport").Condition.Bool["aws:SecureTransport"]).toBe("false");
    expect(st.find((s: any) => s.Sid === "DenyUnencryptedObjectUploads").Effect).toBe("Deny");
  });

  it("grants the API append-only access to the audit table and no delete/scan anywhere", () => {
    const policies = JSON.stringify(R.ApiFunction.Properties.Policies) + JSON.stringify(R.IngestFunction.Properties.Policies);
    expect(policies).not.toMatch(/dynamodb:(DeleteItem|UpdateItem|Scan|BatchWriteItem|\*)/);
    const auditSt = R.ApiFunction.Properties.Policies[0].Statement.find((s: any) => s.Sid === "AuditAppendAndReadOnly");
    expect(auditSt.Action).toEqual(["dynamodb:PutItem", "dynamodb:Query"]);
    expect(R.AuditTable.Properties.DeletionProtectionEnabled).toBe(true);
  });

  it("scopes KMS use through S3/DynamoDB and enables rotation", () => {
    expect(R.DataKey.Properties.EnableKeyRotation).toBe(true);
    const kms = R.ApiFunction.Properties.Policies[0].Statement.find((s: any) => s.Sid === "KmsViaS3AndDynamo");
    expect(kms.Condition.StringEquals["kms:ViaService"]).toHaveLength(2);
  });

  it("protects the API with a Cognito JWT authorizer and MFA", () => {
    expect(R.HttpApi.Properties.Auth.DefaultAuthorizer).toBe("CognitoJwt");
    expect(R.UserPool.Properties.MfaConfiguration).toBe("ON");
    expect(R.UserPool.Properties.AdminCreateUserConfig.AllowAdminCreateUserOnly).toBe(true);
    expect(R.UserPoolClient.Properties.GenerateSecret).toBe(false);
    expect(R.ApiFunction.Properties.Events.Health.Properties.Auth.Authorizer).toBe("NONE");
    expect(R.ApiFunction.Properties.Events.Api.Properties.Auth).toBeUndefined(); // default authorizer applies
  });

  it("limits Bedrock to the configured model and guardrail", () => {
    const bedrock = JSON.stringify(R.ApiFunction.Properties.Policies[1]);
    expect(bedrock).toContain("BedrockInvokeConfiguredModelOnly");
    expect(bedrock).not.toMatch(/"Resource":"\*"/);
    const filters = R.Guardrail.Properties.ContentPolicyConfig.FiltersConfig.map((f: any) => f.Type);
    expect(filters).toContain("PROMPT_ATTACK");
    expect(R.Guardrail.Properties.SensitiveInformationPolicyConfig.RegexesConfig[0].Pattern).toContain("CSMED");
  });

  it("records S3 object-level data events for the intake bucket", () => {
    const sel = R.Trail.Properties.AdvancedEventSelectors[0].FieldSelectors;
    expect(sel).toContainEqual({ Field: "resources.type", Equals: ["AWS::S3::Object"] });
    expect(R.Trail.Properties.EnableLogFileValidation).toBe(true);
  });

  it("routes failed finding ingestion to an encrypted DLQ with retries", () => {
    for (const ev of Object.values<any>(R.IngestFunction.Properties.Events)) {
      expect(ev.Properties.DeadLetterConfig).toBeDefined();
      expect(ev.Properties.RetryPolicy.MaximumRetryAttempts).toBeGreaterThan(0);
    }
    expect(R.IngestDLQ.Properties.KmsMasterKeyId).toBeDefined();
  });

  it("keeps costly or account-wide services opt-in", () => {
    for (const p of ["EnableMacie", "EnableGuardDuty", "EnableSecurityHub", "IncludeManagementEvents"]) expect(tpl.Parameters[p].Default).toBe("false");
    for (const r of ["MacieSession", "GuardDutyDetector", "SecurityHub", "Budget"]) expect(R[r].Condition).toBeDefined();
  });

  it("retains data-bearing resources on stack deletion", () => {
    for (const r of ["DataKey", "IntakeBucket", "EntityTable", "AuditTable", "TrailBucket", "UserPool"]) expect(R[r].DeletionPolicy).toBe("Retain");
  });
});
