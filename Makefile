# CareShield AI — developer commands
.PHONY: backend-install backend-dev backend-test frontend-dev frontend-test check

backend-install:
	cd backend && python3 -m venv .venv && .venv/bin/pip install -e ".[dev]"

backend-dev:  ## API on :8787 with synthetic fixtures + demo identities
	cd backend && DATA_MODE=synthetic AUTH_MODE=demo .venv/bin/uvicorn careshield.api.main:app --port 8787 --reload

backend-test:
	cd backend && .venv/bin/ruff check . && .venv/bin/mypy careshield && .venv/bin/pytest

frontend-dev:
	cd frontend && npm run dev

frontend-test:
	cd frontend && npm run typecheck && npm run lint && npm test

check: backend-test frontend-test
