# Implementation Checklist

Status legend: ✅ implemented & tested · 🟡 implemented, not yet verified against AWS · ⬜ not started · ⛔ blocked (external dependency)

Environment at project start (2026-11-19): no AWS CLI / credentials available on the build machine. All AWS integrations are built as typed adapters with an explicitly labelled **synthetic fixture** mode until an AWS account is connected and deployment is approved.

Architecture decisions (2026-11-19): AWS-native only — AWS SAM/CloudFormation for IaC, AWS Amplify Hosting for the frontend (Terraform removed; no Terraform resources were ever created). Backend is Node.js 22 + TypeScript on AWS Lambda with AWS SDK v3 and Zod (Python/FastAPI prototype removed after verified parity).

## Phase 1 — Repository and application foundation
- ✅ Repository, git identity, GitHub remote
- ✅ Root-level Next.js app (`npm install` / `npm run dev` / `npm run build` from the repo root); backend in `backend/`, infrastructure in `infra/`; Amplify build spec (`amplify.yml`)
- ✅ Frontend scaffold (Next.js 16.4, TS strict, Tailwind 4, Vitest, Playwright desktop+mobile, security headers)
- ✅ Design system tokens (Privacy Laboratory palette, AA-safe text variants, reduced-motion)
- ✅ AppShell, FloatingNavigation (rail + mobile dock), GlobalSearch (⌘K combobox), EnvironmentStatus, demo IdentitySwitcher, Zod-validated API client, TanStack Query; axe WCAG 2.2 AA check passes
- ✅ Page 01 Laboratory Overview — environment facts (no false "protected" claims), Specimen Theatre carousel, grounded Privacy Risk Map (React Flow, lazy), active investigations, recent events, Consent & Secure Referral shortcut
- ✅ Page 02 Privacy Discovery — Specimen Dock secure upload (presigned POST / labelled local intake), targeted Macie jobs with real status polling + setup-required state, findings table with filters, CSMED custom identifier tests incl. false positives, budget-conscious scheduling notes
- ✅ Page 03 Specimen Investigation (Evidence Theatre) — 3-column workspace, Privacy Microscope (drag/click/keyboard lens, masked-only reveal, demo-coordinate labelling, page-level fallback), 5 lenses (PII, Access + React Flow exposure trace, Encryption, Consent, Events), evidence citations, notes + status approvals, Incident Replay (play/pause/scrub/step, source vs recorded time, out-of-order + missing-stage notices)
- ✅ Page 04 Threat Intelligence — searchable/filterable/sortable GuardDuty + Security Hub queue, finding details with triage, Attack Path Explorer (recorded vs inferred edges), verified posture checks (not-evaluated states), admin-only labelled AWS sample findings
- ✅ Page 05 AI Security Analyst — AI Investigator (authorised + redacted evidence preview, cited structured answers, safeguards panel, human review) and AI Security Laboratory tab (8 executed tests, Passed/Failed/Not run/Blocked, assertions, history). Bedrock itself NOT verified (not configured)
- ✅ Page 06 Audit & Compliance — Consent & Secure Referral workflow (FHIR R4-validated resources, grant → allow → withdraw → deny, timeline, limitations), filterable audit trail, APP 6/11/12 evidence mapping, deterministic redacted report export; Settings page
- ✅ Backend: TypeScript (strict) AWS Lambda backend — Zod contracts, synthetic fixtures, default-deny authoriser, append-only audit table design, in-memory + DynamoDB stores, API Gateway v2 router (migrated from an initial Python prototype; see docs/MIGRATION.md)
- ⬜ Synthetic data generator

## Phase 2 — Security foundation
- 🟡 AWS SAM template (`infra/template.yaml`): KMS, S3 (TLS-only, SSE-KMS, BPA), DynamoDB (entities + append-only audit), Cognito (MFA on), HTTP API + JWT authorizer, Lambda (Node.js 22), EventBridge + DLQ, CloudTrail S3 data events, Bedrock Guardrail, Verified Permissions; opt-in Macie/GuardDuty/Security Hub/Budget. Policy-as-code tests pass; **not deployed** (no AWS identity configured)
- 🟡 AWS Amplify Hosting build spec (`amplify.yml`); app not yet connected
- ⬜ Secure upload (presigned, scoped) + authorised document access
- ⛔ Real AWS verification — blocked: no AWS CLI/SAM CLI/profile on the build machine (see `docs/AWS_READINESS.md`)

## Phase 3 — Privacy Discovery (Macie)
## Phase 4 — Evidence Theatre
## Phase 5 — AI Security Analyst (Bedrock)
## Phase 6 — Threat Intelligence (GuardDuty / Security Hub)
## Phase 7 — Secure Referral (Verified Permissions)
## Phase 8 — Hardening and portfolio completion
