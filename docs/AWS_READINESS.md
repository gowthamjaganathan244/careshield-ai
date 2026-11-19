# AWS Readiness Report

**Date:** 2026-11-20 · **Region:** `ap-southeast-2` (Sydney) · **IaC:** AWS SAM (`infra/template.yaml`)

## Discovery performed (read-only)
| Check | Result |
| --- | --- |
| AWS CLI installed | **No** (`aws` not found) |
| AWS SAM CLI installed | **No** (`sam` not found) |
| `~/.aws/config` / credentials / SSO profiles | **None** |
| `AWS_*` environment variables | **None** |

Because no AWS identity is configured, **no AWS resource could be inspected**. Everything below that is marked *Verified* refers only to the local codebase; nothing in AWS has been verified, created or modified.

## Requirements checklist
| Requirement | Current status | Information or action needed |
| --- | --- | --- |
| AWS account | **Missing** (no profile) | Configure a profile with IAM Identity Center: `aws configure sso` (preferred). Never paste keys into chat or code. |
| AWS Region | Assumed `ap-southeast-2` | Confirm Sydney is the deployment Region. |
| IAM permissions | **Unknown** | The deploying identity needs CloudFormation, IAM role creation (CAPABILITY_IAM), S3, KMS, DynamoDB, Lambda, API Gateway, Cognito, EventBridge, SQS, CloudTrail, Logs, Bedrock (Guardrail), Verified Permissions; optionally Macie/GuardDuty/Security Hub/Budgets. |
| S3 + KMS | Defined in template (not deployed) | None; the stack creates a private intake bucket (SSE-KMS, versioning, TLS-only, BPA) and a rotating CMK. |
| Cognito | Defined in template (not deployed) | After deploy: create synthetic users and set `custom:careshield_user_id` (see DEPLOYMENT.md). |
| Macie | **Unknown** | Is Macie already enabled in Sydney? If yes keep `EnableMacie=false` (the stack would fail creating a second session). |
| Bedrock | **Unknown** | Enable model access in the Bedrock console; choose a model or Australian-geography inference profile available in Sydney; provide its ID and ARN. |
| Guardrails | Defined in template (not deployed) | None; created by the stack (prompt-attack, content, PII/regex filters, medical-advice denied topic). |
| GuardDuty | **Unknown** | Is a detector already enabled? If yes keep `EnableGuardDuty=false`. |
| Security Hub | **Unknown** | Is Security Hub CSPM enabled? If yes keep `EnableSecurityHub=false`. |
| CloudTrail | **Unknown** | Existing organisation/account trail? The stack adds a trail for intake-bucket **data events only** by default. |
| Verified Permissions | Defined in template (not deployed) | None. |
| Amplify Hosting | **Missing** | Connect the GitHub repo in the Amplify console (root app; `amplify.yml` provided). Requires your GitHub authorisation in the console. |

## Exact information or actions needed from you
1. **Install tools** (local, free): `brew install awscli aws-sam-cli`. *Discoverable automatically:* no — needs your machine. *Charges:* none.
2. **Authenticate securely:** `aws configure sso` → profile name (e.g. `careshield`). Tell me only the **profile name**. *Where:* IAM Identity Center → AWS access portal. *Charges:* none.
3. **Bedrock model choice:** in the Bedrock console (Sydney) → *Model access*, enable a model; then tell me the model/inference-profile **ID**. *Discoverable:* yes, once a profile exists (`aws bedrock list-foundation-models`, `list-inference-profiles`). *Charges:* per token when used. *If not enabled:* the AI Analyst shows "setup required"; the AI Security Lab still runs with the labelled test double.
4. **Existing security services:** whether Macie / GuardDuty / Security Hub are already enabled. *Discoverable:* yes, read-only, once a profile exists (`macie2 get-macie-session`, `guardduty list-detectors`, `securityhub describe-hub`). *Charges if enabled:* yes (see costs). *If not enabled:* Privacy Discovery / Threat Intelligence show setup-required or not-evaluated states.
5. **Budget alert email** (optional) for an AWS Budgets alert (alerts only — budgets do not cap spend).
6. **Approval to deploy** after reviewing the resource list and costs below.

## Resources the stack would create (on approval)
KMS key + alias · 3 S3 buckets (intake, access logs, CloudTrail) · 2 DynamoDB tables (entities, append-only audit) · Cognito user pool + app client · HTTP API (JWT authorizer, throttling, access logs) · 2 Lambda functions (API, ingestion) · 3 EventBridge rules · SQS DLQ + CloudWatch alarm · CloudTrail trail (S3 data events) · Bedrock Guardrail + version · Verified Permissions policy store + 2 policies · *optional:* Macie session + CSMED custom identifier, GuardDuty detector, Security Hub, Budget.

## Expected costs (approximate — verify in the AWS Pricing Calculator)
Portfolio-scale usage with synthetic data. Prices change; treat as order-of-magnitude only.
| Item | Notes |
| --- | --- |
| Lambda, HTTP API, DynamoDB on-demand, S3, SQS, Logs | Typically cents per month at demo volume; free tier may apply. |
| KMS customer-managed key | ~US$1/month per key plus requests. |
| CloudTrail data events | Charged per 100k data events; cents at demo volume. A second copy of management events is billable (off by default). |
| Amazon Macie | Per bucket monitored per month plus per GB inspected; tiny synthetic files cost cents. A free trial may apply. |
| Amazon GuardDuty | Free trial, then usage-based (CloudTrail/S3 event volume). |
| Security Hub CSPM | Per security check and finding ingestion; default standards are **not** enabled by this stack. |
| Amazon Bedrock + Guardrails | Per input/output token (model-dependent) and per text unit evaluated by guardrails; cents for demo prompts. |
| Verified Permissions | Per authorisation request; negligible at demo volume. |
| Amplify Hosting | Build minutes + storage/transfer + SSR requests; small for a demo. |
| Cognito | Lite tier free allowance covers a handful of synthetic users. |

## Approval requirements
- **Deploying the stack** (creates billable resources): needs your explicit approval.
- **Enabling Macie / GuardDuty / Security Hub** (account-wide, billable): separate approval each.
- **Creating Cognito users, uploading synthetic documents, running Macie jobs or Bedrock calls:** billable usage; approval as part of the demo plan.
- Nothing will be deleted or replaced in your account without explicit approval. Data-bearing resources use `DeletionPolicy: Retain`.

## Features that work now (no AWS required)
All six pages, the TypeScript Lambda backend (local API Gateway adapter), the AI Security Laboratory (adversarial test double), the Consent & Secure Referral workflow, audit/reporting, and the full test suites (backend 131, frontend unit 36, e2e 70).

## Prioritised blockers
1. No AWS identity configured (blocks all discovery, deployment and live verification).
2. Bedrock model access/selection (blocks live AI analysis and the Bedrock lab engine).
3. Status of existing Macie / GuardDuty / Security Hub (determines stack parameters).
4. Amplify ↔ GitHub connection (console authorisation).
