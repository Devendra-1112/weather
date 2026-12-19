from __future__ import annotations

import hmac
import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

from app.config import settings
from app.ml.readiness import check_ml_readiness
from app.routers.ai import router as ai_router
from app.routers.health import router as health_router
from app.routers.ml import router as ml_router

logger = logging.getLogger("climatecast.ml")


@asynccontextmanager
async def lifespan(_app: FastAPI):
    readiness = check_ml_readiness(settings, verify_sha256=False)
    logger.info(
        "ClimateCast ML startup | env=%s models=%d/%s version_match=%s dataset_ready=%s rss_mb=%s",
        settings.environment,
        len(readiness["models_loaded"]),
        readiness["expected_model_version"],
        readiness["version_match"],
        readiness["dataset_ready"],
        readiness["process_rss_mb"],
    )
    if settings.environment == "production" and not readiness["internal_auth_configured"]:
        logger.warning(
            "INTERNAL_SERVICE_TOKEN is empty in production; configure a shared secret with Express backend."
        )
    if settings.environment == "production" and not readiness["artifact_files_ok"]:
        logger.warning("Missing ML artifacts in production: %s", readiness["missing_artifacts"])
    yield


app = FastAPI(
    title="ClimateCast AI - ML & AI Orchestration Service",
    version="0.2.0",
    description="Weather AI tool orchestration and machine learning forecasting service.",
    lifespan=lifespan,
)


@app.middleware("http")
async def internal_service_auth_middleware(request: Request, call_next):
    path = request.url.path
    expected_token = settings.internal_service_token.strip()
    if expected_token and (path.startswith("/api/v1/ml") or path.startswith("/internal/")):
        supplied = request.headers.get("x-internal-token", "")
        if not supplied or not hmac.compare_digest(supplied, expected_token):
            return JSONResponse(
                status_code=401,
                content={
                    "success": False,
                    "error": {
                        "code": "UNAUTHORIZED_INTERNAL_CALL",
                        "message": "Invalid or missing X-Internal-Token header.",
                    },
                },
            )
    return await call_next(request)


app.include_router(health_router)
app.include_router(ai_router)
app.include_router(ml_router)


@app.get("/")
def root() -> dict[str, str]:
    return {
        "service": "climatecast-ml-service",
        "status": "running",
        "health": "/health",
    }
