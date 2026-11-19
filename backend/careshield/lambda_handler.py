"""AWS Lambda entrypoint (API Gateway HTTP API → Mangum → FastAPI)."""

from mangum import Mangum

from .api.app import create_app

handler = Mangum(create_app(), lifespan="off")
