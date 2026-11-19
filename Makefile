# CareShield AI — developer commands (Node.js 22 + TypeScript)
.PHONY: install backend-dev backend-test frontend-dev frontend-test e2e check

install:
	cd backend && npm ci
	cd frontend && npm ci

backend-dev:  ## Local API on :8787 (synthetic fixtures + demo identities; same code path as Lambda)
	cd backend && npm run dev

backend-test:
	cd backend && npm run typecheck && npm test

frontend-dev:
	cd frontend && npm run dev

frontend-test:
	cd frontend && npm run typecheck && npm run lint && npm test

e2e:
	cd frontend && npm run e2e

check: backend-test frontend-test e2e
