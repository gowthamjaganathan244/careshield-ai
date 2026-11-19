"""Runtime configuration, read once from environment variables."""

from __future__ import annotations

import os
from dataclasses import dataclass
from functools import lru_cache
from typing import Literal

DataMode = Literal["synthetic", "aws"]
AuthMode = Literal["demo", "cognito"]


class ConfigError(RuntimeError):
    pass


@dataclass(frozen=True)
class Settings:
    data_mode: DataMode
    auth_mode: AuthMode
    region: str
    environment: str
    allowed_origins: tuple[str, ...]
    intake_bucket: str | None
    table_name: str | None
    kms_key_arn: str | None
    bedrock_model_id: str | None
    bedrock_guardrail_id: str | None
    bedrock_guardrail_version: str | None
    max_upload_bytes: int

    def validate(self) -> Settings:
        if self.auth_mode == "demo" and self.data_mode != "synthetic":
            # Demo identities are a local-development convenience only.
            raise ConfigError("AUTH_MODE=demo is only permitted when DATA_MODE=synthetic")
        if self.data_mode == "aws":
            missing = [n for n, v in (("INTAKE_BUCKET", self.intake_bucket), ("TABLE_NAME", self.table_name)) if not v]
            if missing:
                raise ConfigError(f"DATA_MODE=aws requires: {', '.join(missing)}")
        return self


def _mode(name: str, default: str, allowed: tuple[str, ...]) -> str:
    value = os.environ.get(name, default)
    if value not in allowed:
        raise ConfigError(f"{name} must be one of {allowed}, got {value!r}")
    return value


def load_settings() -> Settings:
    origins = os.environ.get("ALLOWED_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000,http://127.0.0.1:4317")
    return Settings(
        data_mode=_mode("DATA_MODE", "synthetic", ("synthetic", "aws")),  # type: ignore[arg-type]
        auth_mode=_mode("AUTH_MODE", "demo", ("demo", "cognito")),  # type: ignore[arg-type]
        region=os.environ.get("AWS_REGION", "ap-southeast-2"),
        environment=os.environ.get("CARESHIELD_ENV", "local"),
        allowed_origins=tuple(o.strip() for o in origins.split(",") if o.strip()),
        intake_bucket=os.environ.get("INTAKE_BUCKET"),
        table_name=os.environ.get("TABLE_NAME"),
        kms_key_arn=os.environ.get("KMS_KEY_ARN"),
        bedrock_model_id=os.environ.get("BEDROCK_MODEL_ID"),
        bedrock_guardrail_id=os.environ.get("BEDROCK_GUARDRAIL_ID"),
        bedrock_guardrail_version=os.environ.get("BEDROCK_GUARDRAIL_VERSION"),
        max_upload_bytes=int(os.environ.get("MAX_UPLOAD_BYTES", str(10 * 1024 * 1024))),
    ).validate()


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return load_settings()
