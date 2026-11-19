"""ASGI entrypoint for local development: ``uvicorn careshield.api.main:app``."""

from .app import create_app

app = create_app()
