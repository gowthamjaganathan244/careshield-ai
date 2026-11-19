# Deployment (AWS SAM + Amplify Hosting)

> Do not run these steps until the deployment has been reviewed and approved (see `AWS_READINESS.md`). Synthetic data only.

## Prerequisites
- AWS CLI v2 and AWS SAM CLI installed; Node.js 22.
- An IAM Identity Center profile: `aws configure sso --profile careshield`.
- Bedrock model access enabled in `ap-southeast-2` (optional; required for live AI analysis).

## 1. Validate and build
```bash
cd infra
sam validate --lint --profile careshield --region ap-southeast-2
sam build            # esbuild bundles backend/src/handlers/{api,ingest}.ts
```

## 2. Review the change set (no changes applied yet)
```bash
sam deploy --guided --no-execute-changeset --profile careshield --region ap-southeast-2 \
  --stack-name careshield-portfolio --capabilities CAPABILITY_IAM
```
Inspect the change set in the CloudFormation console. Keep `EnableMacie`, `EnableGuardDuty` and `EnableSecurityHub` as `false` if those services already exist in the account.

## 3. Execute (after approval)
Execute the reviewed change set in the console or re-run `sam deploy` without `--no-execute-changeset`.

## 4. Post-deployment
1. **Seed synthetic data** into DynamoDB (fixtures in `backend/src/data/fixtures.json`) — a seed script will use the same Zod schemas.
2. **Create synthetic users** in Cognito (admin-created only, MFA required) and set `custom:careshield_user_id` to the matching fixture ID (`u-analyst`, `u-gp`, …). The frontend sends the **ID token** (custom attributes are not in access tokens).
3. **Amplify Hosting:** connect the GitHub repository (root app, `amplify.yml`) and set `NEXT_PUBLIC_API_BASE_URL` to the `ApiUrl` stack output. Update the stack's `AllowedOrigin` parameter to the Amplify URL.
4. **Bedrock:** set `BedrockModelId` / `BedrockModelArn` stack parameters to the approved model or inference profile.

## 5. Verify (record results honestly)
- `GET /api/health` → 200; any other route without a token → 401.
- Upload a synthetic PDF → object has `ServerSideEncryption: aws:kms`.
- CloudTrail shows `PutObject`/`GetObject` data events for the intake bucket.
- Run a targeted Macie job → finding arrives via EventBridge → appears in Privacy Discovery.
- AI Security Laboratory → run the Bedrock engine; record pass/fail per test.

## Teardown
```bash
sam delete --stack-name careshield-portfolio --profile careshield --region ap-southeast-2
```
Data-bearing resources (KMS key, buckets, tables, user pool) are **retained** by design; delete them manually only after confirming they belong to this stack (check the `aws:cloudformation:stack-name` tag). Disable Macie/GuardDuty/Security Hub only if this stack enabled them.
