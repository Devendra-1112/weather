"""Verified ML artifact loading and forecast serving (never fabricates predictions)."""

from __future__ import annotations

import json
import math
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

import joblib
import numpy as np
import pandas as pd

from app.config import settings
from app.ml.cleaner import DEFAULT_PROCESSED_CSV
from app.ml.features import (
    ALL_MODEL_FEATURES,
    SUPPORTED_TARGETS,
    UnsupportedHorizonError,
    build_causal_city_features,
    validate_horizon_and_target,
)
from app.weather_sdk.client import OpenMeteoSDKClient
from app.weather_sdk.processors import extract_hourly_dataframe

REPO_ROOT = Path(__file__).resolve().parents[3]
DEFAULT_MODELS_DIR = REPO_ROOT / "models"

TARGET_UNITS = {
    "temperature_celsius": "°C",
    "feels_like_celsius": "°C",
    "humidity": "%",
    "wind_kph": "km/h",
    "precip_mm": "mm",
}


class MlInferenceError(RuntimeError):
    def __init__(self, message: str, code: str, status_code: int = 422, details: dict[str, Any] | None = None) -> None:
        super().__init__(message)
        self.code = code
        self.status_code = status_code
        self.details = details or {}


def _haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.atan2(math.sqrt(a), math.sqrt(1 - a))


class ModelRegistry:
    """Loads persisted model artifacts and cleaned dataset for verified inference."""

    def __init__(
        self,
        models_dir: Path = DEFAULT_MODELS_DIR,
        cleaned_csv: Path = DEFAULT_PROCESSED_CSV,
    ) -> None:
        self.models_dir = models_dir
        self.cleaned_csv = cleaned_csv
        self._card_cache: dict[str, Any] | None = None
        self._artifacts: dict[str, dict[str, Any]] = {}
        self._cleaned_df_cache: pd.DataFrame | None = None

    def clear_cache(self) -> None:
        self._card_cache = None
        self._artifacts.clear()
        self._cleaned_df_cache = None

    def get_model_card(self) -> dict[str, Any]:
        if self._card_cache is not None:
            return self._card_cache
        card_path = self.models_dir / "model_card.json"
        if not card_path.is_file():
            raise MlInferenceError(
                "No trained ML model_card.json exists in models/ yet.",
                code="MODEL_UNAVAILABLE",
                status_code=503,
            )
        self._card_cache = json.loads(card_path.read_text(encoding="utf-8"))
        return self._card_cache

    def get_artifact(self, target_variable: str, horizon: str = "24h") -> dict[str, Any]:
        key = f"{target_variable}:{horizon}"
        if key in self._artifacts:
            return self._artifacts[key]
        card = self.get_model_card()
        target_info = card.get("models_by_target", {}).get(target_variable)
        if not target_info:
            raise MlInferenceError(
                f"No trained artifact registered for target '{target_variable}' at horizon '{horizon}'.",
                code="MODEL_UNAVAILABLE",
                status_code=503,
            )
        artifact_path = self.models_dir / str(target_info["artifact_file"])
        if not artifact_path.is_file():
            raise MlInferenceError(
                f"Serialized model artifact missing at {artifact_path.name}.",
                code="MODEL_UNAVAILABLE",
                status_code=503,
            )
        self._artifacts[key] = joblib.load(artifact_path)
        return self._artifacts[key]

    def get_cleaned_df(self) -> pd.DataFrame:
        if self._cleaned_df_cache is not None:
            return self._cleaned_df_cache
        if not self.cleaned_csv.is_file():
            raise MlInferenceError(
                "Cleaned dataset not found; run cleaner pipeline first.",
                code="DATASET_UNAVAILABLE",
                status_code=503,
            )
        self._cleaned_df_cache = pd.read_csv(self.cleaned_csv, low_memory=False)
        return self._cleaned_df_cache

    def resolve_eligible_city(
        self,
        location: str | None = None,
        latitude: float | None = None,
        longitude: float | None = None,
    ) -> dict[str, Any]:
        card = self.get_model_card()
        catalog: list[dict[str, Any]] = card.get("eligible_cities", [])

        if location:
            q = location.strip().lower()
            exact = [
                c
                for c in catalog
                if c["location_name"].lower() == q or c["city_id"].lower() == q
            ]
            if exact:
                return {**exact[0], "distance_km": 0.0}
            partial = [
                c
                for c in catalog
                if q in c["location_name"].lower() or q in c["city_id"].lower()
            ]
            if partial:
                return {**partial[0], "distance_km": 0.0}

        if latitude is not None and longitude is not None and catalog:
            best_city = None
            best_dist = float("inf")
            for c in catalog:
                d = _haversine_km(latitude, longitude, float(c["latitude"]), float(c["longitude"]))
                if d < best_dist:
                    best_dist = d
                    best_city = c
            if best_city is not None and best_dist <= 100.0:
                return {**best_city, "distance_km": round(best_dist, 2)}
            raise MlInferenceError(
                f"Coordinates ({latitude}, {longitude}) are {best_dist:.1f} km from the nearest eligible city "
                f"in the training repository ({best_city['city_id'] if best_city else 'none'}). "
                "Cannot generate a reliable city-grounded ML forecast for an unsupported location.",
                code="UNSUPPORTED_LOCATION",
                status_code=422,
                details={"nearest_eligible_city": best_city["city_id"] if best_city else None, "distance_km": round(best_dist, 2)},
            )

        raise MlInferenceError(
            f"Location '{location or 'unspecified'}' does not meet minimum dataset history/coverage requirements "
            "(>=180 unique days, >=75% coverage, 20-28h sampling).",
            code="UNSUPPORTED_LOCATION",
            status_code=422,
            details={"eligible_cities_count": len(catalog)},
        )

    def predict_24h(
        self,
        location: str | None = None,
        latitude: float | None = None,
        longitude: float | None = None,
        target_variable: str = "temperature_celsius",
        horizon: str = "24h",
        use_live_sdk_origin: bool = False,
    ) -> dict[str, Any]:
        try:
            validate_horizon_and_target(target_variable, horizon)
        except UnsupportedHorizonError as exc:
            raise MlInferenceError(
                str(exc),
                code="UNSUPPORTED_HORIZON",
                status_code=422,
                details={"supported_horizons": ["24h"]},
            ) from exc
        except ValueError as exc:
            raise MlInferenceError(
                str(exc),
                code="UNSUPPORTED_TARGET",
                status_code=422,
                details={"supported_targets": list(SUPPORTED_TARGETS)},
            ) from exc

        city_meta = self.resolve_eligible_city(location=location, latitude=latitude, longitude=longitude)
        card = self.get_model_card()
        artifact = self.get_artifact(target_variable, horizon)
        target_info = card["models_by_target"][target_variable]

        cleaned_df = self.get_cleaned_df()
        city_df = cleaned_df[cleaned_df["city_id"] == city_meta["city_id"]].copy()
        if len(city_df) < 7:
            raise MlInferenceError(
                f"Insufficient clean historical rows for {city_meta['city_id']}.",
                code="INSUFFICIENT_HISTORY",
                status_code=422,
            )

        origin_source = "cleaned_dataset_latest_observation"
        if use_live_sdk_origin:
            # Fetch live current/recent day weather via Open-Meteo Python SDK as fresh origin input
            try:
                with OpenMeteoSDKClient(cache_ttl_seconds=900) as sdk:
                    resp, _meta = sdk.fetch_forecast_raw(
                        latitude=float(city_meta["latitude"]),
                        longitude=float(city_meta["longitude"]),
                        hourly_variables=[
                            "temperature_2m",
                            "apparent_temperature",
                            "relative_humidity_2m",
                            "precipitation",
                            "wind_speed_10m",
                            "surface_pressure",
                            "cloud_cover",
                        ],
                        forecast_days=1,
                    )
                    hdf = extract_hourly_dataframe(
                        resp,
                        [
                            "temperature_2m",
                            "apparent_temperature",
                            "relative_humidity_2m",
                            "precipitation",
                            "wind_speed_10m",
                            "surface_pressure",
                            "cloud_cover",
                        ],
                    )
                    if not hdf.empty:
                        now_row = city_df.sort_values("last_updated_epoch").iloc[-1].copy()
                        latest_h = hdf.iloc[0]
                        now_epoch = int(datetime.now(timezone.utc).timestamp())
                        now_row["last_updated_epoch"] = now_epoch
                        now_row["last_updated"] = datetime.fromtimestamp(now_epoch, tz=timezone.utc).strftime("%Y-%m-%d %H:%M")
                        now_row["temperature_celsius"] = float(latest_h["temperature_2m"])
                        now_row["feels_like_celsius"] = float(latest_h["apparent_temperature"])
                        now_row["humidity"] = float(latest_h["relative_humidity_2m"])
                        now_row["precip_mm"] = float(latest_h["precipitation"])
                        now_row["wind_kph"] = float(latest_h["wind_speed_10m"])
                        now_row["pressure_mb"] = float(latest_h["surface_pressure"])
                        now_row["cloud"] = float(latest_h["cloud_cover"])
                        city_df = pd.concat([city_df.tail(15), pd.DataFrame([now_row])], ignore_index=True)
                        origin_source = "live_open_meteo_python_sdk_origin"
            except Exception:
                # Fall back cleanly to latest verified dataset observation if live fetch fails
                city_df = city_df.tail(20)

        feat_df = build_causal_city_features(city_df.tail(20))
        latest = feat_df.iloc[-1].copy()
        origin_epoch = int(latest["last_updated_epoch"])
        target_epoch = origin_epoch + 86400
        target_dt = pd.to_datetime(latest["last_updated"]) + timedelta(hours=24)

        doy = float(target_dt.day_of_year)
        hr = float(target_dt.hour + target_dt.minute / 60.0)
        latest["target_sin_doy"] = math.sin(2.0 * math.pi * doy / 365.25)
        latest["target_cos_doy"] = math.cos(2.0 * math.pi * doy / 365.25)
        latest["target_sin_hour"] = math.sin(2.0 * math.pi * hr / 24.0)
        latest["target_cos_hour"] = math.cos(2.0 * math.pi * hr / 24.0)
        latest["target_month"] = float(target_dt.month)
        latest["target_dayofweek"] = float(target_dt.day_of_week)
        latest["lead_hours"] = 24.0

        X_row = pd.DataFrame([{col: latest.get(col, np.nan) for col in ALL_MODEL_FEATURES}])[ALL_MODEL_FEATURES]

        if artifact.get("uses_persistence_fallback"):
            if pd.isna(latest[target_variable]):
                raise MlInferenceError(
                    f"Latest origin observation for '{target_variable}' in {city_meta['city_id']} is missing after cleaning.",
                    code="INSUFFICIENT_HISTORY",
                    status_code=422,
                )
            pred_val = float(latest[target_variable])
        else:
            pipeline = artifact["pipeline"]
            if hasattr(pipeline, "predict") and "CityMonthMean" in type(pipeline).__name__:
                meta_row = pd.DataFrame(
                    [{"city_id": city_meta["city_id"], "target_month": latest["target_month"]}]
                )
                pred_val = float(pipeline.predict(meta_row)[0])
            else:
                pred_val = float(pipeline.predict(X_row)[0])

        if target_variable == "humidity":
            pred_val = float(np.clip(pred_val, 0.0, 100.0))
        elif target_variable in ("wind_kph", "precip_mm"):
            pred_val = float(max(0.0, pred_val))

        q05 = float(artifact["val_q05"])
        q95 = float(artifact["val_q95"])
        lower = pred_val + q05
        upper = pred_val + q95
        if target_variable == "humidity":
            lower = max(0.0, lower)
            upper = min(100.0, upper)
        elif target_variable in ("wind_kph", "precip_mm"):
            lower = max(0.0, lower)

        selected_name = str(target_info["selected_model"])
        selected_test_metrics = target_info["benchmarks"][selected_name]["test"]
        persistence_test_metrics = target_info["benchmarks"]["persistence_baseline"]["test"]

        return {
            "location": city_meta,
            "target_variable": target_variable,
            "forecast_horizon": horizon,
            "prediction": {
                "value": round(pred_val, 3),
                "unit": TARGET_UNITS.get(target_variable, ""),
                "origin_observed_value": (
                    round(float(latest[target_variable]), 3)
                    if pd.notna(latest[target_variable])
                    else None
                ),
            },
            "confidence_interval_90pct": {
                "lower": round(lower, 3),
                "upper": round(upper, 3),
                "validation_residual_std": artifact["val_residual_std"],
                "basis": "Empirical 5th/95th residual quantiles on held-out chronological validation split",
            },
            "model_name": selected_name,
            "model_version": card["model_version"],
            "beats_baselines_on_test": target_info["beats_all_baselines_on_test"],
            "training_data_range": target_info["splits"]["train_range_utc"],
            "evaluation_metrics": {
                "selected_model_test": selected_test_metrics,
                "persistence_baseline_test": persistence_test_metrics,
            },
            "prediction_timestamp": {
                "generated_at_utc": datetime.now(timezone.utc).isoformat(),
                "origin_timestamp_utc": pd.to_datetime(origin_epoch, unit="s", utc=True).isoformat(),
                "target_timestamp_utc": pd.to_datetime(target_epoch, unit="s", utc=True).isoformat(),
            },
            "data_provenance": {
                "prediction_kind": "CLIMATECAST_ML_STATISTICAL_MODEL",
                "origin_features_source": origin_source,
                "training_dataset": "Kaggle GlobalWeatherRepository (cleaned v1)",
                "raw_dataset_sha256": card.get("raw_dataset_sha256"),
                "note": "Statistical ML prediction trained on historical repository snapshots; distinct from Open-Meteo numerical weather prediction forecasts.",
            },
        }


default_registry = ModelRegistry(
    models_dir=settings.models_dir,
    cleaned_csv=settings.data_dir / "processed" / "global_weather_cleaned_v1.csv",
)
