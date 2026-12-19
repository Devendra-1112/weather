import platform
import struct
import sys

from fastapi import APIRouter

from app.ai.llm_provider import create_llm_provider
from app.config import settings
from app.ml.readiness import check_ml_readiness

router = APIRouter(tags=["health"])


def _check_ml_packages() -> dict[str, str]:
    import joblib
    import numpy
    import pandas
    import sklearn
    import statsmodels
    import xgboost

    return {
        "pandas": pandas.__version__,
        "numpy": numpy.__version__,
        "scikit_learn": sklearn.__version__,
        "xgboost": xgboost.__version__,
        "statsmodels": statsmodels.__version__,
        "joblib": joblib.__version__,
    }


@router.get("/health")
def health_check() -> dict[str, object]:
    provider_status = create_llm_provider(settings).status()
    ml_packages = _check_ml_packages()
    readiness = check_ml_readiness(settings, verify_sha256=False)

    return {
        "success": True,
        "service": "climatecast-ml-service",
        "status": "healthy",
        "environment": settings.environment,
        "python": {
            "version": sys.version.split()[0],
            "architecture": platform.architecture()[0],
            "pointer_bits": struct.calcsize("P") * 8,
            "executable": sys.executable,
        },
        "ai": {
            "configured_provider": provider_status.configured_provider,
            "configured_model": provider_status.configured_model,
            "api_key_configured": provider_status.api_key_configured,
            "deterministic_fallback_enabled": provider_status.deterministic_fallback_enabled,
            "active_mode": provider_status.active_mode,
        },
        "ml": {
            "packages": ml_packages,
            **readiness,
        },
    }
