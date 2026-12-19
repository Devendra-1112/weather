"""Leakage-free feature engineering, target alignment, and chronological splitting."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

import numpy as np
import pandas as pd

SUPPORTED_TARGETS = (
    "temperature_celsius",
    "feels_like_celsius",
    "humidity",
    "wind_kph",
    "precip_mm",
)

HORIZON_CONFIG: dict[str, dict[str, Any]] = {
    "1h": {
        "supported": False,
        "reason": "Hourly 1h horizon is unsupported: dataset snapshots are daily (~24h median interval; <=1.5h pairs <0.01%).",
    },
    "6h": {
        "supported": False,
        "reason": "Sub-daily 6h horizon is unsupported: dataset snapshots are daily (~24h median interval; 5-7h pairs ~0.11%).",
    },
    "24h": {
        "supported": True,
        "min_lead_hours": 20.0,
        "max_lead_hours": 28.0,
        "split_gap_hours": 48.0,
    },
}

ORIGIN_WEATHER_FEATURES = [
    "temperature_celsius",
    "feels_like_celsius",
    "humidity",
    "wind_kph",
    "pressure_mb",
    "precip_mm",
    "cloud",
    "visibility_km",
    "uv_index",
    "gust_kph",
    "air_quality_PM2.5",
    "air_quality_Ozone",
    "daylight_minutes",
]

ENGINEERED_FEATURES = [
    "lag1_temperature_c",
    "lag2_temperature_c",
    "lag3_temperature_c",
    "lag1_feels_like_c",
    "lag1_humidity",
    "lag1_wind_kph",
    "lag1_precip_mm",
    "lag1_pressure_mb",
    "temp_diff_1d",
    "pressure_diff_1d",
    "humidity_diff_1d",
    "roll3_mean_temp",
    "roll3_std_temp",
    "roll7_mean_temp",
    "roll7_std_temp",
    "roll7_mean_humidity",
    "roll7_mean_wind_kph",
    "roll7_sum_precip_mm",
    "target_sin_doy",
    "target_cos_doy",
    "target_sin_hour",
    "target_cos_hour",
    "origin_sin_hour",
    "origin_cos_hour",
    "target_month",
    "target_dayofweek",
    "lead_hours",
    "canonical_latitude",
    "abs_latitude",
    "canonical_longitude",
]

ALL_MODEL_FEATURES = ORIGIN_WEATHER_FEATURES + ENGINEERED_FEATURES


class UnsupportedHorizonError(ValueError):
    """Raised when an unsupported forecasting horizon is requested."""


@dataclass(frozen=True)
class SplitResult:
    train: pd.DataFrame
    val: pd.DataFrame
    test: pd.DataFrame
    train_start_utc: str
    train_end_utc: str
    val_start_utc: str
    val_end_utc: str
    test_start_utc: str
    test_end_utc: str
    gap_hours_train_val: float
    gap_hours_val_test: float


def validate_horizon_and_target(target_col: str, horizon: str) -> dict[str, Any]:
    if target_col not in SUPPORTED_TARGETS:
        raise ValueError(
            f"Unsupported target '{target_col}'. Choose from: {list(SUPPORTED_TARGETS)}"
        )
    if horizon not in HORIZON_CONFIG:
        raise UnsupportedHorizonError(
            f"Unknown horizon '{horizon}'. Valid options: {list(HORIZON_CONFIG.keys())}"
        )
    cfg = HORIZON_CONFIG[horizon]
    if not cfg["supported"]:
        raise UnsupportedHorizonError(str(cfg["reason"]))
    return cfg


def build_causal_city_features(city_df: pd.DataFrame) -> pd.DataFrame:
    """Compute strictly causal features (<= t) for a single city's chronologically sorted DataFrame."""
    df = city_df.sort_values("last_updated_epoch").reset_index(drop=True).copy()

    # Contiguity mask: lag 1 valid only when step is within [20h, 28h]
    dt1_h = df["last_updated_epoch"].diff() / 3600.0
    valid_lag1 = (dt1_h >= 20.0) & (dt1_h <= 28.0)

    dt2_h = df["last_updated_epoch"].diff(2) / 3600.0
    valid_lag2 = (dt2_h >= 42.0) & (dt2_h <= 54.0)

    dt3_h = df["last_updated_epoch"].diff(3) / 3600.0
    valid_lag3 = (dt3_h >= 64.0) & (dt3_h <= 80.0)

    df["lag1_temperature_c"] = df["temperature_celsius"].shift(1).where(valid_lag1)
    df["lag2_temperature_c"] = df["temperature_celsius"].shift(2).where(valid_lag2)
    df["lag3_temperature_c"] = df["temperature_celsius"].shift(3).where(valid_lag3)
    df["lag1_feels_like_c"] = df["feels_like_celsius"].shift(1).where(valid_lag1)
    df["lag1_humidity"] = df["humidity"].shift(1).where(valid_lag1)
    df["lag1_wind_kph"] = df["wind_kph"].shift(1).where(valid_lag1)
    df["lag1_precip_mm"] = df["precip_mm"].shift(1).where(valid_lag1)
    df["lag1_pressure_mb"] = df["pressure_mb"].shift(1).where(valid_lag1)

    df["temp_diff_1d"] = df["temperature_celsius"] - df["lag1_temperature_c"]
    df["pressure_diff_1d"] = df["pressure_mb"] - df["lag1_pressure_mb"]
    df["humidity_diff_1d"] = df["humidity"] - df["lag1_humidity"]

    # Strict backward rolling windows (closed on <= t, never peeking into t+1)
    df["roll3_mean_temp"] = df["temperature_celsius"].rolling(window=3, min_periods=1).mean()
    df["roll3_std_temp"] = df["temperature_celsius"].rolling(window=3, min_periods=2).std().fillna(0.0)
    df["roll7_mean_temp"] = df["temperature_celsius"].rolling(window=7, min_periods=1).mean()
    df["roll7_std_temp"] = df["temperature_celsius"].rolling(window=7, min_periods=2).std().fillna(0.0)
    df["roll7_mean_humidity"] = df["humidity"].rolling(window=7, min_periods=1).mean()
    df["roll7_mean_wind_kph"] = df["wind_kph"].rolling(window=7, min_periods=1).mean()
    df["roll7_sum_precip_mm"] = df["precip_mm"].rolling(window=7, min_periods=1).sum()

    origin_dt = pd.to_datetime(df["last_updated"], errors="coerce")
    origin_hour = origin_dt.dt.hour + origin_dt.dt.minute / 60.0
    df["origin_sin_hour"] = np.sin(2.0 * np.pi * origin_hour / 24.0)
    df["origin_cos_hour"] = np.cos(2.0 * np.pi * origin_hour / 24.0)
    df["abs_latitude"] = df["canonical_latitude"].abs()

    return df


def build_supervised_dataset(
    cleaned_df: pd.DataFrame,
    target_col: str = "temperature_celsius",
    horizon: str = "24h",
    eligible_only: bool = True,
) -> pd.DataFrame:
    """Create leakage-free (X_t -> y_{t+horizon}) rows aligned strictly on valid intervals."""
    horizon_cfg = validate_horizon_and_target(target_col, horizon)
    min_h = float(horizon_cfg["min_lead_hours"])
    max_h = float(horizon_cfg["max_lead_hours"])

    work = cleaned_df.copy()
    if eligible_only and "is_eligible_city" in work.columns:
        work = work[work["is_eligible_city"].astype(bool)].copy()

    if work.empty:
        return pd.DataFrame()

    parts: list[pd.DataFrame] = []
    for _city_id, grp in work.groupby("city_id", sort=False):
        feat_df = build_causal_city_features(grp)
        feat_df["origin_epoch"] = feat_df["last_updated_epoch"]
        feat_df["target_epoch"] = feat_df["last_updated_epoch"].shift(-1)
        feat_df["target_local_dt"] = feat_df["last_updated"].shift(-1)
        feat_df["lead_hours"] = (feat_df["target_epoch"] - feat_df["origin_epoch"]) / 3600.0
        feat_df["target_value"] = feat_df[target_col].shift(-1)
        feat_df["persistence_baseline"] = feat_df[target_col]

        valid_pair = (
            feat_df["lead_hours"].notna()
            & (feat_df["lead_hours"] >= min_h)
            & (feat_df["lead_hours"] <= max_h)
            & feat_df["target_value"].notna()
            & feat_df["persistence_baseline"].notna()
        )
        aligned = feat_df[valid_pair].copy()
        if aligned.empty:
            continue

        # Target-timestamp calendar & diurnal clocks (known deterministically at issuance t)
        tgt_dt = pd.to_datetime(aligned["target_local_dt"], errors="coerce")
        doy = tgt_dt.dt.day_of_year.astype(float)
        hr = (tgt_dt.dt.hour + tgt_dt.dt.minute / 60.0).astype(float)
        aligned["target_sin_doy"] = np.sin(2.0 * np.pi * doy / 365.25)
        aligned["target_cos_doy"] = np.cos(2.0 * np.pi * doy / 365.25)
        aligned["target_sin_hour"] = np.sin(2.0 * np.pi * hr / 24.0)
        aligned["target_cos_hour"] = np.cos(2.0 * np.pi * hr / 24.0)
        aligned["target_month"] = tgt_dt.dt.month.astype(float)
        aligned["target_dayofweek"] = tgt_dt.dt.day_of_week.astype(float)
        parts.append(aligned)

    if not parts:
        return pd.DataFrame()

    supervised = pd.concat(parts, ignore_index=True)
    supervised = supervised.sort_values(["target_epoch", "city_id"]).reset_index(drop=True)
    return supervised


def chronological_split_with_gap(
    supervised_df: pd.DataFrame,
    train_ratio: float = 0.70,
    val_ratio: float = 0.15,
    gap_hours: float = 48.0,
) -> SplitResult:
    """Split supervised rows strictly chronologically with a temporal purge gap between splits."""
    if supervised_df.empty:
        raise ValueError("Cannot split empty supervised DataFrame")

    df = supervised_df.sort_values("target_epoch").reset_index(drop=True)
    gap_seconds = gap_hours * 3600.0

    q_train = float(df["target_epoch"].quantile(train_ratio))
    train = df[df["target_epoch"] <= q_train].copy()
    if train.empty:
        raise ValueError("Training split is empty")

    max_train_target = float(train["target_epoch"].max())
    after_train = df[df["origin_epoch"] >= (max_train_target + gap_seconds)].copy()
    if after_train.empty:
        raise ValueError("No rows remain after train+gap cutoff")

    val_share_of_remaining = val_ratio / max(1e-6, (1.0 - train_ratio))
    q_val = float(after_train["target_epoch"].quantile(min(0.9, val_share_of_remaining)))
    val = after_train[after_train["target_epoch"] <= q_val].copy()
    if val.empty:
        raise ValueError("Validation split is empty")

    max_val_target = float(val["target_epoch"].max())
    test = after_train[after_train["origin_epoch"] >= (max_val_target + gap_seconds)].copy()
    if test.empty:
        raise ValueError("Test split is empty after val+gap cutoff")

    def _iso(epoch_val: float) -> str:
        return pd.to_datetime(int(epoch_val), unit="s", utc=True).isoformat()

    actual_gap_tv = (float(val["origin_epoch"].min()) - max_train_target) / 3600.0
    actual_gap_vt = (float(test["origin_epoch"].min()) - max_val_target) / 3600.0

    return SplitResult(
        train=train,
        val=val,
        test=test,
        train_start_utc=_iso(float(train["origin_epoch"].min())),
        train_end_utc=_iso(max_train_target),
        val_start_utc=_iso(float(val["origin_epoch"].min())),
        val_end_utc=_iso(max_val_target),
        test_start_utc=_iso(float(test["origin_epoch"].min())),
        test_end_utc=_iso(float(test["target_epoch"].max())),
        gap_hours_train_val=round(actual_gap_tv, 2),
        gap_hours_val_test=round(actual_gap_vt, 2),
    )
