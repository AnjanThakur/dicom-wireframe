"""Separate loopback-only listener inside the gateway container; never published."""
from fastapi import FastAPI
from fastapi.responses import JSONResponse
from .config import Settings
from .store import Store


def create_ops():
    app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
    store = Store(Settings.from_environment().database_url)

    @app.get("/ops/health")
    async def health():
        try:
            async with store.connection() as conn:
                await conn.execute("SELECT 1 FROM gateway.schema_migrations LIMIT 1")
            return {"status":"ok"}
        except Exception:
            return JSONResponse({"status":"unavailable"}, status_code=503)
    return app
