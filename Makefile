# CareShield AI — convenience wrappers (npm scripts at the repository root are canonical)
.PHONY: install dev backend-dev test backend-test e2e check

install:
	npm ci
	npm run backend:install

dev:            ## Next.js on :3000
	npm run dev

backend-dev:    ## Local API on :8787 (synthetic fixtures; same code path as Lambda)
	npm run backend:dev

test:
	npm run typecheck && npm run lint && npm test

backend-test:
	npm run backend:test

e2e:
	npm run e2e

check:
	npm run check
