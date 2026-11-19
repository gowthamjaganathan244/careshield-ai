# CareShield AI — The Privacy Laboratory

> **Portfolio engineering project.** CareShield AI is a production-inspired AWS healthcare security and generative-AI demonstration for the Australian healthcare context. It uses **synthetic data only**. It is not a medical device, is not certified against any regulation, and is not approved for real patient data.

**Signature experience:** The Evidence Theatre
**Primary AWS Region:** `ap-southeast-2` (Sydney)
**Author:** Gowtham Jaganathan

## What it does

Discover → Examine → Trace → Explain → Review → Respond → Prove

- **Privacy Discovery** — Amazon Macie classification of synthetic healthcare documents.
- **Evidence Theatre** — an interactive investigation workspace with a Privacy Microscope, multi-lens examination, exposure trace and incident replay.
- **Threat Intelligence** — GuardDuty / Security Hub finding ingestion and grounded relationship graphs.
- **AI Security Analyst** — Amazon Bedrock (Converse API + Guardrails) answering only from authorised, redacted evidence.
- **Audit & Compliance** — audit trail, a synthetic Consent & Secure Referral workflow, and evidence-oriented Australian Privacy Principle mappings.

## AWS-native architecture

- **Infrastructure as Code:** AWS SAM (CloudFormation) — no third-party IaC
- **Frontend hosting:** AWS Amplify Hosting (Next.js)
- **Backend:** Amazon API Gateway (HTTP API, Cognito JWT authorizer) → AWS Lambda (Python)
- **Data:** Amazon S3 (private, SSE-KMS), AWS KMS, Amazon DynamoDB
- **Identity & authorisation:** Amazon Cognito, Amazon Verified Permissions (Cedar)
- **Security services:** Amazon Macie, Amazon GuardDuty, AWS Security Hub CSPM, AWS CloudTrail, Amazon EventBridge
- **Generative AI:** Amazon Bedrock (Converse API) + Bedrock Guardrails
- **Monitoring:** Amazon CloudWatch, AWS X-Ray, AWS Budgets

## Repository layout

| Path | Contents |
| --- | --- |
| `frontend/` | Next.js + TypeScript application (The Privacy Laboratory UI) |
| `backend/` | Python services (API, Lambda handlers, domain logic) |
| `infra/` | AWS SAM / CloudFormation templates, Cedar policies, Amplify Hosting config |
| `scripts/` | Synthetic data generator and tooling |
| `docs/` | Architecture, threat model, API spec, reports |

## Build status

The project is built incrementally; see [`docs/IMPLEMENTATION_CHECKLIST.md`](docs/IMPLEMENTATION_CHECKLIST.md) for what is implemented, tested, and still planned. Anything not listed as verified there should be treated as not yet implemented.

## Data modes

| Label | Meaning |
| --- | --- |
| **Live AWS** | Returned by a real AWS API in a deployed environment |
| **AWS sample** | AWS-generated sample finding (e.g. GuardDuty `CreateSampleFindings`) |
| **Synthetic fixture** | Deterministic local fixture — never presented as live evidence |

---

*Technical portfolio demonstration — not legal advice and not a claim of regulatory compliance.*
