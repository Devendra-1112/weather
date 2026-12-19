from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from fastapi import APIRouter, HTTPException, Query

from app.config import settings
from app.ml.analytics import ALLOWED_TREND_VARIABLES, compare_cities_historical, compute_weather_trends
from app.ml.anomaly import detect_anomalies_in_observations
from app.ml.features import HORIZON_CONFIG, SUPPORTED_TARGETS
from app.ml.inference import MlInferenceError, default_registry
from app.schemas.ml import AnomalyDetectRequest, MlBatchForecastRequest, MlForecastRequest

router = APIRouter(prefix="/api/v1/ml", tags=["ml"])


def _raise_http(err: MlInferenceError) -> None:
    raise HTTPException(
        status_code=err.status_code,
        detail={
            "success": False,
            "supported": False,
            "error": {
                "code": err.code,
                "message": str(err),
                "details": err.details,
            },
        },
    )


@router.get("/status")
def ml_status() -> dict[str, Any]:
    try:
        card = default_registry.get_model_card()
        models_ready = list(card.get("models_by_target", {}).keys())
        return {
            "success": True,
            "status": "ready",
            "model_version": card.get("model_version"),
            "trained_at_utc": card.get("trained_at_utc"),
            "eligible_cities_count": card.get("eligible_cities_count", 0),
            "supported_targets": models_ready,
            "horizon_feasibility": card.get("horizon_feasibility", HORIZON_CONFIG),
            "isolation_forest_ready": (default_registry.models_dir / "anomaly_isolation_forest.joblib").is_file(),
        }
    except MlInferenceError as exc:
        return {
            "success": True,
            "status": "models_not_loaded",
            "message": str(exc),
            "supported_targets": [],
            "horizon_feasibility": HORIZON_CONFIG,
            "isolation_forest_ready": False,
        }


@router.post("/forecast")
def ml_forecast(req: MlForecastRequest) -> dict[str, Any]:
    if not req.location and (req.latitude is None or req.longitude is None):
        raise HTTPException(
            status_code=400,
            detail={
                "success": False,
                "error": {
                    "code": "VALIDATION_ERROR",
                    "message": "Provide either location name or both latitude and longitude.",
                },
            },
        )
    try:
        result = default_registry.predict_24h(
            location=req.location,
            latitude=req.latitude,
            longitude=req.longitude,
            target_variable=req.target_variable,
            horizon=req.horizon,
            use_live_sdk_origin=req.use_live_sdk_origin,
        )
        return {"success": True, "data": result}
    except MlInferenceError as exc:
        _raise_http(exc)


@router.post("/forecast/batch")
def ml_forecast_batch(req: MlBatchForecastRequest) -> dict[str, Any]:
    results: list[dict[str, Any]] = []
    for item in req.requests:
        try:
            pred = default_registry.predict_24h(
                location=item.location,
                latitude=item.latitude,
                longitude=item.longitude,
                target_variable=item.target_variable,
                horizon=item.horizon,
                use_live_sdk_origin=item.use_live_sdk_origin,
            )
            results.append({"success": True, "data": pred})
        except MlInferenceError as exc:
            results.append(
                {
                    "success": False,
                    "location": item.location or f"{item.latitude},{item.longitude}",
                    "target_variable": item.target_variable,
                    "horizon": item.horizon,
                    "error": {"code": exc.code, "message": str(exc), "details": exc.details},
                }
            )
    return {
        "success": True,
        "data": {
            "total": len(results),
            "succeeded": sum(1 for r in results if r["success"]),
            "results": results,
        },
    }


@router.post("/anomalies/detect")
def ml_detect_anomalies(req: AnomalyDetectRequest) -> dict[str, Any]:
    obs_dicts = [o.model_dump(by_alias=True) for o in req.observations]
    res = detect_anomalies_in_observations(obs_dicts, models_dir=default_registry.models_dir)
    return {"success": True, "data": res}


@router.get("/models")
def ml_models_info() -> dict[str, Any]:
    try:
        card = default_registry.get_model_card()
    except MlInferenceError as exc:
        _raise_http(exc)
    return {
        "success": True,
        "data": {
            "model_version": card["model_version"],
            "trained_at_utc": card["trained_at_utc"],
            "random_seed": card["random_seed"],
            "raw_dataset_sha256": card.get("raw_dataset_sha256"),
            "cleaned_dataset_sha256": card.get("cleaned_dataset_sha256"),
            "eligible_cities_count": card.get("eligible_cities_count"),
            "feature_columns": card.get("feature_columns"),
            "horizon_feasibility": card.get("horizon_feasibility"),
            "models": {
                target: {
                    "selected_model": info["selected_model"],
                    "best_ml_candidate": info["best_ml_candidate"],
                    "beats_all_baselines_on_test": info["beats_all_baselines_on_test"],
                    "artifact_file": info["artifact_file"],
                    "artifact_sha256": info["artifact_sha256"],
                    "uncertainty": info["uncertainty"],
                    "splits": info["splits"],
                }
                for target, info in card.get("models_by_target", {}).items()
            },
        },
    }


@router.get("/metrics")
def ml_evaluation_metrics(target: str | None = Query(default=None)) -> dict[str, Any]:
    try:
        card = default_registry.get_model_card()
    except MlInferenceError as exc:
        _raise_http(exc)

    models_by_target = card.get("models_by_target", {})
    if target is not None:
        if target not in models_by_target:
            raise HTTPException(
                status_code=404,
                detail={
                    "success": False,
                    "error": {
                        "code": "TARGET_NOT_FOUND",
                        "message": f"Target '{target}' not found. Available: {list(models_by_target.keys())}",
                    },
                },
            )
        return {"success": True, "data": {target: models_by_target[target]}}

    return {
        "success": True,
        "data": {
            "model_version": card["model_version"],
            "trained_at_utc": card["trained_at_utc"],
            "supported_targets": list(SUPPORTED_TARGETS),
            "horizon_feasibility": card.get("horizon_feasibility"),
            "models_by_target": models_by_target,
        },
    }


@router.get("/analytics/trends")
def ml_analytics_trends(
    variable: str = Query(default="temperature_celsius"),
    city: str | None = Query(default=None),
    compare_with: str | None = Query(default=None),
) -> dict[str, Any]:
    try:
        cleaned_df = default_registry.get_cleaned_df()
        if city and compare_with:
            comparison = compare_cities_historical(cleaned_df, city, compare_with)
            return {"success": True, "data": comparison}
        trends = compute_weather_trends(
            cleaned_df=cleaned_df,
            variable=variable,
            city_query=city,
            anomaly_summary_path=settings.reports_dir / "anomaly_summary.json",
        )
        return {"success": True, "data": trends}
    except ValueError as exc:
        raise HTTPException(
            status_code=400,
            detail={
                "success": False,
                "error": {
                    "code": "INVALID_ANALYTICS_QUERY",
                    "message": str(exc),
                    "allowed_variables": sorted(ALLOWED_TREND_VARIABLES),
                },
            },
        ) from exc
    except KeyError as exc:
        raise HTTPException(
            status_code=404,
            detail={
                "success": False,
                "error": {"code": "CITY_NOT_FOUND_IN_DATASET", "message": str(exc)},
            },
        ) from exc
    except MlInferenceError as exc:
        _raise_http(exc)


@router.get("/anomalies/summary")
def ml_anomaly_summary() -> dict[str, Any]:
    summary_path = settings.reports_dir / "anomaly_summary.json"
    if not summary_path.is_file():
        raise HTTPException(
            status_code=503,
            detail={
                "success": False,
                "error": {"code": "ANOMALY_SUMMARY_UNAVAILABLE", "message": "Run anomaly pipeline first."},
            },
        )
    return {
        "success": True,
        "data": json.loads(summary_path.read_text(encoding="utf-8")),
    }
