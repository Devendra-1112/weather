import json
from pathlib import Path

import numpy as np
import pandas as pd
import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.ml.anomaly import detect_anomalies_in_observations, evaluate_physical_and_event_rules
from app.ml.baselines import CityMonthMeanBaseline
from app.ml.cleaner import clean_weather_dataframe
from app.ml.features import UnsupportedHorizonError, validate_horizon_and_target
from app.ml.inference import MlInferenceError, ModelRegistry
from app.ml.trainer import compute_regression_metrics, train_all_models
from app.ml.analytics import compute_weather_trends


def _build_synthetic_clean_csv(path: Path, n_days: int = 80) -> pd.DataFrame:
    base_ep = 1715849100
    rows = []
    rng = np.random.default_rng(42)
    for city, lat, lon, base_t in [("Delhi", 28.61, 77.21, 28.0), ("Mumbai", 19.08, 72.88, 30.0)]:
        for d in range(n_days):
            ep = base_ep + d * 86400
            dt_str = pd.to_datetime(ep, unit="s", utc=True).strftime("%Y-%m-%d %H:%M")
            temp = base_t + 4.0 * np.sin(2 * np.pi * d / 30.0) + float(rng.normal(0, 0.4))
            rows.append(
                {
                    "country": "India",
                    "location_name": city,
                    "latitude": lat,
                    "longitude": lon,
                    "timezone": "Asia/Kolkata",
                    "last_updated_epoch": ep,
                    "last_updated": dt_str,
                    "temperature_celsius": round(temp, 2),
                    "temperature_fahrenheit": round(temp * 9 / 5 + 32, 2),
                    "condition_text": "Clear",
                    "wind_mph": 6.0,
                    "wind_kph": round(10.0 + float(rng.uniform(0, 5)), 2),
                    "wind_degree": 120,
                    "wind_direction": "ESE",
                    "pressure_mb": 1012.0,
                    "pressure_in": 29.88,
                    "precip_mm": 0.0 if d % 5 else 2.5,
                    "precip_in": 0.0,
                    "humidity": int(np.clip(55 + 10 * np.cos(2 * np.pi * d / 20.0), 10, 100)),
                    "cloud": 20,
                    "feels_like_celsius": round(temp + 1.2, 2),
                    "feels_like_fahrenheit": 80.0,
                    "visibility_km": 10.0,
                    "visibility_miles": 6.0,
                    "uv_index": 6.0,
                    "gust_mph": 8.0,
                    "gust_kph": 14.0,
                    "air_quality_Carbon_Monoxide": 260.0,
                    "air_quality_Ozone": 48.0,
                    "air_quality_Nitrogen_dioxide": 14.0,
                    "air_quality_Sulphur_dioxide": 4.0,
                    "air_quality_PM2.5": 28.0,
                    "air_quality_PM10": 42.0,
                    "air_quality_us-epa-index": 2,
                    "air_quality_gb-defra-index": 2,
                    "sunrise": "05:45 AM",
                    "sunset": "06:30 PM",
                    "moonrise": "01:00 PM",
                    "moonset": "01:00 AM",
                    "moon_phase": "Full Moon",
                    "moon_illumination": 100,
                }
            )
    cleaned, _ = clean_weather_dataframe(pd.DataFrame(rows))
    cleaned["is_eligible_city"] = True
    cleaned.to_csv(path, index=False)
    return cleaned


def test_regression_metrics_and_mape_zero_guard() -> None:
    y_true = np.array([0.0, 10.0, 20.0])
    y_pred = np.array([0.5, 11.0, 19.0])
    m = compute_regression_metrics(y_true, y_pred, allow_mape=True)
    # MAPE must be omitted when target hits 0
    assert m["mape_pct"] is None
    assert m["mae"] > 0

    m_hum = compute_regression_metrics(np.array([50.0, 60.0]), np.array([55.0, 58.0]), allow_mape=True)
    assert m_hum["mape_pct"] is not None


def test_training_serialization_and_registry_inference(tmp_path: Path) -> None:
    cleaned_csv = tmp_path / "cleaned.csv"
    models_dir = tmp_path / "models"
    cleaned_df = _build_synthetic_clean_csv(cleaned_csv, n_days=80)

    card = train_all_models(
        cleaned_csv=cleaned_csv,
        cleaning_manifest_path=tmp_path / "missing_manifest.json",
        models_dir=models_dir,
        targets=("temperature_celsius", "humidity"),
    )
    assert (models_dir / "model_card.json").is_file()
    assert (models_dir / "forecaster_temperature_celsius_24h.joblib").is_file()
    assert "temperature_celsius" in card["models_by_target"]
    assert CityMonthMeanBaseline.__module__ == "app.ml.baselines"

    # Load from serialized registry and predict
    reg = ModelRegistry(models_dir=models_dir, cleaned_csv=cleaned_csv)
    pred = reg.predict_24h(location="Delhi", target_variable="temperature_celsius", horizon="24h")
    assert pred["forecast_horizon"] == "24h"
    assert isinstance(pred["prediction"]["value"], float)
    assert pred["confidence_interval_90pct"]["lower"] <= pred["confidence_interval_90pct"]["upper"]
    assert pred["data_provenance"]["prediction_kind"] == "CLIMATECAST_ML_STATISTICAL_MODEL"

    # Reject unsupported horizon and unsupported city
    with pytest.raises(MlInferenceError) as h_err:
        reg.predict_24h(location="Delhi", target_variable="temperature_celsius", horizon="1h")
    assert h_err.value.code == "UNSUPPORTED_HORIZON"

    with pytest.raises(MlInferenceError) as c_err:
        reg.predict_24h(location="Atlantis", target_variable="temperature_celsius", horizon="24h")
    assert c_err.value.code == "UNSUPPORTED_LOCATION"

    # Trends analytics returns short-term caveat & sample size
    trends = compute_weather_trends(cleaned_df, variable="temperature_celsius", city_query="Delhi")
    assert trends["sample_size"] == 80
    assert "does NOT establish long-term climate change" in trends["caveat"] or "do NOT establish long-term climate change" in trends["caveat"]


def test_anomaly_detection_distinguishes_data_quality_from_weather_events(tmp_path: Path) -> None:
    obs = [
        {
            "city_id": "Kiribati / Tarawa",
            "timestamp_utc": "2024-07-17T00:45:00Z",
            "temperature_celsius": 28.6,
            "air_quality_Sulphur_dioxide": -9999.0,
        },
        {
            "city_id": "Ethiopia / Addis Ababa",
            "timestamp_utc": "2026-07-26T08:30:00Z",
            "temperature_celsius": 14.9,
            "pressure_mb": 771.0,
        },
        {
            "city_id": "Burundi / Bujumbura",
            "timestamp_utc": "2024-06-23T15:45:00Z",
            "temperature_celsius": 22.5,
            "wind_kph": 2963.2,
        },
    ]
    res = detect_anomalies_in_observations(obs, models_dir=tmp_path)
    cats = {a["variable"]: a["category"] for a in res["anomalies"]}
    assert cats["air_quality_Sulphur_dioxide"] == "data_quality_error"
    assert cats["wind_kph"] == "data_quality_error"
    assert cats["pressure_mb"] == "potentially_unusual_meteorological_event"


def test_ml_endpoints_handle_unavailable_models_and_validation_cleanly(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    empty_reg = ModelRegistry(models_dir=tmp_path / "empty_models", cleaned_csv=tmp_path / "missing.csv")
    monkeypatch.setattr("app.routers.ml.default_registry", empty_reg)

    client = TestClient(app)
    status_resp = client.get("/api/v1/ml/status")
    assert status_resp.status_code == 200
    assert status_resp.json()["status"] == "models_not_loaded"

    fc_missing = client.post(
        "/api/v1/ml/forecast",
        json={"location": "Delhi", "target_variable": "temperature_celsius", "horizon": "24h"},
    )
    assert fc_missing.status_code == 503
    assert fc_missing.json()["detail"]["error"]["code"] == "MODEL_UNAVAILABLE"

    bad_req = client.post("/api/v1/ml/forecast", json={"target_variable": "temperature_celsius"})
    assert bad_req.status_code == 400
