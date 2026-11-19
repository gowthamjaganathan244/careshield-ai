# Backend migration: Python prototype → TypeScript AWS Lambda

**Date:** 2026-11-19 · **Branch:** `feat/typescript-backend`

## Why
The final architecture is Next.js + TypeScript end to end, with AWS Lambda (Node.js 22), AWS SDK v3, Zod, DynamoDB and AWS SAM. The initial FastAPI/Mangum prototype was replaced; no Python, FastAPI, Mangum or Terraform remains in the active codebase. Historical commits still contain the prototype (history was not rewritten).

## Approach
1. Built the TypeScript backend in `backend-ts/` alongside the working Python backend.
2. Kept API contracts identical (snake_case JSON, same routes, same error envelope) so the frontend needed no changes.
3. Exported the deterministic synthetic fixtures once to `src/data/fixtures.json` (validated by Zod on load).
4. Ported every Python test scenario to Vitest.
5. Ran the complete frontend Playwright suite against the TypeScript backend: **54/54 passed (desktop + mobile)**.
6. Only then removed `backend/` (Python) and promoted `backend-ts/` → `backend/`.

## Architectural improvements (not a line-by-line port)
| Area | Python prototype | TypeScript backend |
| --- | --- | --- |
| Runtime | FastAPI + Mangum | Native Lambda handlers; dependency-free API Gateway v2 router |
| Persistence | In-memory only | `Store` interface: in-memory (local/tests) + DynamoDB single-table (GSI1 org listing) |
| Audit | Append-only list | Separate audit table; conditional `PutItem` only; IAM grants PutItem/Query only |
| AWS SDK | boto3 | AWS SDK v3 modular clients (S3 presigned POST SigV4, Macie2, GuardDuty, CloudTrail, STS) |
| Validation | Pydantic | Zod (shared contract style with the frontend) |
| Local dev | uvicorn | `src/local/server.ts` converts HTTP requests into API Gateway v2 events and invokes the same app as Lambda |
| DOCX check | `zipfile` | ZIP central-directory scan (no dependency) |

## Test mapping
| Python file (tests) | TypeScript file | Notes |
| --- | --- | --- |
| `test_api_foundation.py` (21) | `foundation.test.ts` | + CORS allowlist test; pagination/validation cases merged |
| `test_authz.py` (9) | `authz.test.ts` | identical scenarios |
| `test_discovery.py` (24, 2 parametrised) | `discovery.test.ts` | identical scenarios; S3 POST policy now asserted on SDK v3 output |
| `test_ingest_handler.py` (5, 1 parametrised) | `ingestHandler.test.ts` | identical scenarios |
| `test_evidence.py` (12) | `evidence.test.ts` | S3 posture now mocked with `aws-sdk-client-mock` |
| `test_threats.py` (12, 1 parametrised) | `threats.test.ts` | identical scenarios |

Python: 83 test functions / 95 executions. TypeScript: 78 test definitions / 91 executions (some related assertions merged). All scenarios covered.

## Not changed by the migration
- No AWS resources existed, so nothing was migrated or deleted in AWS.
- AWS integrations remain **unverified against a live account** until deployment is approved.
