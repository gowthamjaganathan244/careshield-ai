"""FastAPI application factory (runs locally with uvicorn, on Lambda via Mangum)."""

from __future__ import annotations

import logging
import re
import uuid
from collections.abc import Awaitable, Callable

from fastapi import FastAPI, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from ..adapters import Adapters, build_adapters
from ..authz import Authoriser
from ..config import Settings, get_settings
from ..errors import ApiError
from ..store import InMemoryStore
from . import (
    routes_core,
    routes_discovery,
    routes_documents,
    routes_evidence,
    routes_graph,
    routes_investigations,
    routes_threats,
)

log = logging.getLogger("careshield.api")
_CORRELATION_RE = re.compile(r"^[A-Za-z0-9._-]{8,64}$")


def _error(
    status: int, code: str, message: str, correlation_id: str, details: list[dict[str, str]] | None = None
) -> JSONResponse:
    body: dict[str, object] = {"error": {"code": code, "message": message, "correlation_id": correlation_id}}
    if details:
        body["error"]["details"] = details  # type: ignore[index]
    return JSONResponse(status_code=status, content=body, headers={"X-Correlation-Id": correlation_id})


def create_app(
    settings: Settings | None = None,
    store: InMemoryStore | None = None,
    authz: Authoriser | None = None,
    adapters: Adapters | None = None,
) -> FastAPI:
    settings = settings or get_settings()
    store = store or InMemoryStore.seeded()
    app = FastAPI(
        title="CareShield AI API",
        version="0.1.0",
        docs_url="/docs" if settings.environment == "local" else None,
        redoc_url=None,
    )
    app.state.settings = settings
    app.state.store = store
    app.state.authz = authz or Authoriser(store)
    app.state.adapters = adapters or build_adapters(settings)

    app.add_middleware(
        CORSMiddleware,
        allow_origins=list(settings.allowed_origins),
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
        allow_headers=["Authorization", "Content-Type", "X-Correlation-Id", "X-CareShield-Demo-User"],
        expose_headers=["X-Correlation-Id"],
        allow_credentials=False,
        max_age=600,
    )

    @app.middleware("http")
    async def correlation_and_headers(
        request: Request, call_next: Callable[[Request], Awaitable[Response]]
    ) -> Response:
        incoming = request.headers.get("x-correlation-id", "")
        request.state.correlation_id = incoming if _CORRELATION_RE.match(incoming) else f"req-{uuid.uuid4().hex}"
        response = await call_next(request)
        response.headers["X-Correlation-Id"] = request.state.correlation_id
        response.headers["Cache-Control"] = "no-store"
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["Referrer-Policy"] = "no-referrer"
        return response

    @app.exception_handler(ApiError)
    async def api_error(request: Request, exc: ApiError) -> JSONResponse:
        return _error(exc.status, exc.code, exc.message, request.state.correlation_id)

    @app.exception_handler(RequestValidationError)
    async def validation_error(request: Request, exc: RequestValidationError) -> JSONResponse:
        details = [
            {"field": ".".join(str(p) for p in e.get("loc", [])), "issue": str(e.get("msg", ""))} for e in exc.errors()
        ]
        return _error(422, "validation_error", "Request validation failed", request.state.correlation_id, details)

    @app.exception_handler(StarletteHTTPException)
    async def http_error(request: Request, exc: StarletteHTTPException) -> JSONResponse:
        code = {404: "not_found", 405: "method_not_allowed"}.get(exc.status_code, "http_error")
        return _error(exc.status_code, code, "Request could not be completed", request.state.correlation_id)

    @app.exception_handler(Exception)
    async def unhandled(request: Request, exc: Exception) -> JSONResponse:
        log.exception("unhandled error correlation_id=%s", request.state.correlation_id)
        return _error(500, "internal_error", "An unexpected error occurred", request.state.correlation_id)

    app.include_router(routes_core.router)
    app.include_router(routes_documents.router)
    app.include_router(routes_investigations.router)
    app.include_router(routes_investigations.events_router)
    app.include_router(routes_graph.router)
    app.include_router(routes_discovery.router)
    app.include_router(routes_evidence.router)
    app.include_router(routes_threats.router)
    return app
