from __future__ import annotations

from collections.abc import Callable

import pytest
from fastapi.testclient import TestClient

from careshield.api.app import create_app
from careshield.config import Settings
from careshield.store import InMemoryStore


def make_settings(**overrides: object) -> Settings:
    base: dict[str, object] = dict(
        data_mode="synthetic",
        auth_mode="demo",
        region="ap-southeast-2",
        environment="test",
        allowed_origins=("http://localhost:3000",),
        intake_bucket=None,
        table_name=None,
        kms_key_arn=None,
        bedrock_model_id=None,
        bedrock_guardrail_id=None,
        bedrock_guardrail_version=None,
        max_upload_bytes=10 * 1024 * 1024,
    )
    base.update(overrides)
    return Settings(**base).validate()  # type: ignore[arg-type]


@pytest.fixture
def store() -> InMemoryStore:
    return InMemoryStore.seeded()


@pytest.fixture
def client(store: InMemoryStore) -> TestClient:
    return TestClient(create_app(settings=make_settings(), store=store))


@pytest.fixture
def as_user(client: TestClient) -> Callable[[str], dict[str, str]]:
    def headers(user_id: str) -> dict[str, str]:
        return {"X-CareShield-Demo-User": user_id}

    return headers
