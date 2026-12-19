import numpy as np
import pandas as pd
import pytest

from app.ml.cleaner import clean_weather_dataframe
from app.ml.features import (
    ALL_MODEL_FEATURES,
    UnsupportedHorizonError,
    build_causal_city_features,
    build_supervised_dataset,
    chronological_split_with_gap,
    validate_horizon_and_target,
)


def _make_sample_raw_df(n_days: int = 20, with_gap_at_day: int | None = None) -> pd.DataFrame:
    base_epoch = 1715849100  # 2024-05-16 08:45:00 UTC
    rows = []
    for day in range(n_days):
        if with_gap_at_day is not None and day == with_gap_at_day:
            continue
        ep = base_epoch + day * 86400
        dt_str = pd.to_datetime(ep, unit="s", utc=True).strftime("%Y-%m-%d %H:%M")
        rows.append(
            {
                "country": "India",
                "location_name": "Vijayawada",
                "latitude": 16.51,
                "longitude": 80.65,
                "timezone": "Asia/Kolkata",
                "last_updated_epoch": ep,
                "last_updated": dt_str,
                "temperature_celsius": 25.0 + day * 0.5,
                "temperature_fahrenheit": (25.0 + day * 0.5) * 9 / 5 + 32,
                "condition_text": "Clear",
                "wind_mph": 6.0,
                "wind_kph": 10.0 + (day % 3),
                "wind_degree": 120,
                "wind_direction": "ESE",
                "pressure_mb": 1012.0 - day * 0.1,
                "pressure_in": 29.88,
                "precip_mm": 0.0 if day % 4 else 2.5,
                "precip_in": 0.0,
                "humidity": 60 + (day % 10),
                "cloud": 15,
                "feels_like_celsius": 26.0 + day * 0.5,
                "feels_like_fahrenheit": 78.8,
                "visibility_km": 10.0,
                "visibility_miles": 6.0,
                "uv_index": 6.0,
                "gust_mph": 8.0,
                "gust_kph": 13.0,
                "air_quality_Carbon_Monoxide": 250.0,
                "air_quality_Ozone": 45.0,
                "air_quality_Nitrogen_dioxide": 12.0,
                "air_quality_Sulphur_dioxide": 3.0,
                "air_quality_PM2.5": 22.0,
                "air_quality_PM10": 35.0,
                "air_quality_us-epa-index": 2,
                "air_quality_gb-defra-index": 2,
                "sunrise": "05:45 AM",
                "sunset": "06:30 PM",
                "moonrise": "01:00 PM",
                "moonset": "01:00 AM",
                "moon_phase": "Waxing Gibbous",
                "moon_illumination": 55,
            }
        )
    return pd.DataFrame(rows)


def test_cleaner_removes_imperial_duplicates_and_nullifies_sentinels_without_fabricating() -> None:
    raw = _make_sample_raw_df(n_days=5)
    # Inject 1 duplicate and known sentinels
    raw.loc[1, "air_quality_Carbon_Monoxide"] = -9999.0
    raw.loc[2, "temperature_celsius"] = 79.3
    raw.loc[3, "pressure_mb"] = 3006.0
    raw = pd.concat([raw, raw.iloc[[0]]], ignore_index=True)

    cleaned, manifest = clean_weather_dataframe(raw)
    assert manifest["business_key_duplicates_removed"] == 1
    assert "temperature_fahrenheit" not in cleaned.columns
    assert pd.isna(cleaned.loc[1, "air_quality_Carbon_Monoxide"])
    assert pd.isna(cleaned.loc[2, "temperature_celsius"])
    assert pd.isna(cleaned.loc[3, "pressure_mb"])


def test_unsupported_horizons_1h_and_6h_are_rejected() -> None:
    with pytest.raises(UnsupportedHorizonError):
        validate_horizon_and_target("temperature_celsius", "1h")
    with pytest.raises(UnsupportedHorizonError):
        validate_horizon_and_target("temperature_celsius", "6h")
    assert validate_horizon_and_target("temperature_celsius", "24h")["supported"] is True


def test_causal_features_prevent_future_leakage_and_respect_gaps() -> None:
    # Build 10 days with day 5 missing (48h gap between day 4 and day 6)
    raw = _make_sample_raw_df(n_days=10, with_gap_at_day=5)
    cleaned, _ = clean_weather_dataframe(raw)

    # Perturb future day 8 temperature dramatically and verify earlier features (day <= 7) remain identical
    cleaned_perturbed = cleaned.copy()
    cleaned_perturbed.loc[cleaned_perturbed.index[-1], "temperature_celsius"] = 58.0

    feat_orig = build_causal_city_features(cleaned)
    feat_pert = build_causal_city_features(cleaned_perturbed)

    # All causal features for rows before the last row must be 100% invariant to future perturbation
    pd.testing.assert_frame_equal(
        feat_orig.iloc[:-1][["roll3_mean_temp", "roll7_mean_temp", "lag1_temperature_c"]],
        feat_pert.iloc[:-1][["roll3_mean_temp", "roll7_mean_temp", "lag1_temperature_c"]],
    )

    # At day 6 (immediately after missing day 5), lag1_temperature_c MUST be NaN (48h != [20, 28]h)
    day6_row = feat_orig[feat_orig["local_date"] == feat_orig["local_date"].iloc[5]].iloc[0]
    assert pd.isna(day6_row["lag1_temperature_c"])

    # In supervised dataset (eligible_only=False for small test df), the gap pair day4 -> day6 is excluded
    sup = build_supervised_dataset(cleaned, target_col="temperature_celsius", horizon="24h", eligible_only=False)
    assert ((sup["lead_hours"] >= 20.0) & (sup["lead_hours"] <= 28.0)).all()
    assert len(sup) == 7  # 0->1, 1->2, 2->3, 3->4, 6->7, 7->8, 8->9


def test_chronological_split_enforces_strict_48h_purge_gap() -> None:
    raw = _make_sample_raw_df(n_days=40)
    cleaned, _ = clean_weather_dataframe(raw)
    sup = build_supervised_dataset(cleaned, target_col="temperature_celsius", horizon="24h", eligible_only=False)

    split = chronological_split_with_gap(sup, train_ratio=0.70, val_ratio=0.15, gap_hours=48.0)

    assert split.gap_hours_train_val >= 48.0
    assert split.gap_hours_val_test >= 48.0
    assert split.train["target_epoch"].max() + 48 * 3600 <= split.val["origin_epoch"].min()
    assert split.val["target_epoch"].max() + 48 * 3600 <= split.test["origin_epoch"].min()
    assert "target_value" not in ALL_MODEL_FEATURES
    assert "persistence_baseline" not in ALL_MODEL_FEATURES
