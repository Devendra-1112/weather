"""Read-only cleaning and versioning pipeline for GlobalWeatherRepository.csv.

Preserves data/raw/GlobalWeatherRepository.csv unmodified and writes a cleaned,
versioned dataset under data/processed/ along with a detailed cleaning manifest.
Never fabricates missing values or removes physically valid weather extremes.
"""

from __future__ import annotations

import argparse
import hashlib
import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd

REPO_ROOT = Path(__file__).resolve().parents[3]
DEFAULT_RAW_CSV = REPO_ROOT / "data" / "raw" / "GlobalWeatherRepository.csv"
DEFAULT_RAW_MANIFEST = REPO_ROOT / "data" / "raw" / "dataset_manifest.json"
DEFAULT_PROCESSED_CSV = REPO_ROOT / "data" / "processed" / "global_weather_cleaned_v1.csv"
DEFAULT_CLEANING_MANIFEST = REPO_ROOT / "data" / "processed" / "cleaning_manifest_v1.json"

IMPERIAL_DUPLICATE_COLUMNS = [
    "temperature_fahrenheit",
    "wind_mph",
    "gust_mph",
    "pressure_in",
    "precip_in",
    "visibility_miles",
]

MIN_ELIGIBLE_UNIQUE_DAYS = 180
MIN_ELIGIBLE_COVERAGE_RATIO = 0.75
MIN_MEDIAN_INTERVAL_HOURS = 20.0
MAX_MEDIAN_INTERVAL_HOURS = 28.0


def compute_sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def _parse_hhmm_to_minutes(series: pd.Series) -> pd.Series:
    parsed = pd.to_datetime(series, format="%I:%M %p", errors="coerce")
    return parsed.dt.hour * 60 + parsed.dt.minute


def clean_weather_dataframe(raw_df: pd.DataFrame) -> tuple[pd.DataFrame, dict[str, Any]]:
    """Clean raw Global Weather Repository records deterministically without fabrication."""
    df = raw_df.copy()
    initial_rows = int(len(df))
    initial_cols = int(len(df.columns))

    # 1. Timestamp validation & sorting
    df["timestamp_utc"] = pd.to_datetime(df["last_updated_epoch"], unit="s", utc=True, errors="coerce")
    df["local_dt"] = pd.to_datetime(df["last_updated"], errors="coerce")
    invalid_timestamp_rows = int((df["timestamp_utc"].isna() | df["local_dt"].isna()).sum())
    df = df[df["timestamp_utc"].notna() & df["local_dt"].notna()].copy()

    # 2. Deduplication on (country, location_name, last_updated_epoch)
    exact_dups = int(df.duplicated().sum())
    key_cols = ["country", "location_name", "last_updated_epoch"]
    before_dedup = len(df)
    df = df.sort_values(["country", "location_name", "last_updated_epoch"]).drop_duplicates(
        subset=key_cols, keep="first"
    )
    key_dups_removed = int(before_dedup - len(df))

    # 3. Canonical city identity & stabilized median coordinates (fixes minor 2-4 decimal rounding drift)
    df["city_id"] = df["country"].astype(str).str.strip() + " / " + df["location_name"].astype(str).str.strip()
    city_coords = (
        df.groupby("city_id")[["latitude", "longitude"]]
        .median()
        .rename(columns={"latitude": "canonical_latitude", "longitude": "canonical_longitude"})
    )
    df = df.merge(city_coords, on="city_id", how="left")

    # 4. Drop redundant imperial duplicate columns
    dropped_imperial = [c for c in IMPERIAL_DUPLICATE_COLUMNS if c in df.columns]
    df = df.drop(columns=dropped_imperial)

    # 5. Handle known sentinel values & physically impossible sensor errors -> NaN (never fabricate!)
    sentinel_conversions: dict[str, int] = {}

    def nullify_where(col: str, mask: pd.Series, label: str) -> None:
        if col not in df.columns:
            return
        count = int(mask.fillna(False).sum())
        sentinel_conversions[label] = count
        if count > 0:
            df.loc[mask, col] = np.nan

    nullify_where("air_quality_Carbon_Monoxide", df["air_quality_Carbon_Monoxide"] < 0, "negative_co_sentinel")
    nullify_where("air_quality_Sulphur_dioxide", df["air_quality_Sulphur_dioxide"] < 0, "negative_so2_sentinel")
    nullify_where("air_quality_PM10", df["air_quality_PM10"] < 0, "negative_pm10_error")
    nullify_where("air_quality_PM2.5", df["air_quality_PM2.5"] < 0, "negative_pm2_5_error")
    nullify_where(
        "temperature_celsius",
        (df["temperature_celsius"] < -90.0) | (df["temperature_celsius"] > 60.0),
        "implausible_temperature_c",
    )
    nullify_where(
        "feels_like_celsius",
        (df["feels_like_celsius"] < -105.0) | (df["feels_like_celsius"] > 75.0),
        "implausible_feels_like_c",
    )
    # Note: Keep 750-850 mb high-altitude station pressures; nullify physically impossible >1090 or <500 mb
    nullify_where(
        "pressure_mb",
        (df["pressure_mb"] < 500.0) | (df["pressure_mb"] > 1090.0),
        "implausible_pressure_mb",
    )
    nullify_where("wind_kph", (df["wind_kph"] < 0.0) | (df["wind_kph"] > 450.0), "implausible_wind_kph")
    nullify_where("gust_kph", (df["gust_kph"] < 0.0) | (df["gust_kph"] > 450.0), "implausible_gust_kph")
    nullify_where("humidity", (df["humidity"] < 0) | (df["humidity"] > 100), "implausible_humidity")
    nullify_where("precip_mm", df["precip_mm"] < 0.0, "negative_precip_mm")
    nullify_where("uv_index", df["uv_index"] < 0.0, "negative_uv_index")

    # 6. Derive daylight duration (minutes) safely
    if {"sunrise", "sunset"}.issubset(df.columns):
        sr_min = _parse_hhmm_to_minutes(df["sunrise"])
        ss_min = _parse_hhmm_to_minutes(df["sunset"])
        daylight = ss_min - sr_min
        daylight = daylight.where(daylight >= 0, daylight + 1440)
        df["daylight_minutes"] = daylight.astype(float)

    # 7. Per-city interval & eligibility assessment (transparent criteria)
    df["local_date"] = df["local_dt"].dt.strftime("%Y-%m-%d")
    df = df.sort_values(["city_id", "last_updated_epoch"]).reset_index(drop=True)
    df["prev_obs_gap_hours"] = df.groupby("city_id")["last_updated_epoch"].diff() / 3600.0

    city_eval_rows: list[dict[str, Any]] = []
    for city_id, grp in df.groupby("city_id", sort=True):
        n_obs = int(len(grp))
        dates = pd.to_datetime(grp["local_date"]).drop_duplicates().sort_values()
        n_unique_days = int(len(dates))
        span_days = int((dates.iloc[-1] - dates.iloc[0]).days) + 1
        coverage_ratio = round(n_unique_days / span_days, 4) if span_days > 0 else 0.0
        intervals = grp["prev_obs_gap_hours"].dropna()
        median_interval_h = round(float(intervals.median()), 2) if not intervals.empty else None
        pct_daily_aligned = (
            round(float(((intervals >= 20.0) & (intervals <= 28.0)).mean()) * 100.0, 2)
            if not intervals.empty
            else 0.0
        )

        is_eligible = (
            n_unique_days >= MIN_ELIGIBLE_UNIQUE_DAYS
            and coverage_ratio >= MIN_ELIGIBLE_COVERAGE_RATIO
            and median_interval_h is not None
            and MIN_MEDIAN_INTERVAL_HOURS <= median_interval_h <= MAX_MEDIAN_INTERVAL_HOURS
        )
        city_eval_rows.append(
            {
                "city_id": city_id,
                "country": str(grp["country"].iloc[0]),
                "location_name": str(grp["location_name"].iloc[0]),
                "canonical_latitude": round(float(grp["canonical_latitude"].iloc[0]), 4),
                "canonical_longitude": round(float(grp["canonical_longitude"].iloc[0]), 4),
                "timezone": str(grp["timezone"].iloc[0]),
                "observation_count": n_obs,
                "unique_local_dates": n_unique_days,
                "first_date": dates.iloc[0].strftime("%Y-%m-%d"),
                "last_date": dates.iloc[-1].strftime("%Y-%m-%d"),
                "coverage_ratio": coverage_ratio,
                "median_interval_hours": median_interval_h,
                "pct_daily_20_28h_aligned": pct_daily_aligned,
                "is_eligible_for_forecasting": is_eligible,
            }
        )

    city_eval_df = pd.DataFrame(city_eval_rows)
    eligible_set = set(city_eval_df.loc[city_eval_df["is_eligible_for_forecasting"], "city_id"])
    df["is_eligible_city"] = df["city_id"].isin(eligible_set)

    # Global sampling interval summary for horizon justification
    all_intervals = df["prev_obs_gap_hours"].dropna()
    horizon_feasibility = {
        "total_consecutive_pairs": int(len(all_intervals)),
        "pairs_1h_le_1_5h": int((all_intervals <= 1.5).sum()),
        "pairs_6h_5_to_7h": int(((all_intervals >= 5.0) & (all_intervals <= 7.0)).sum()),
        "pairs_24h_20_to_28h": int(((all_intervals >= 20.0) & (all_intervals <= 28.0)).sum()),
        "pairs_gap_gt_28h": int((all_intervals > 28.0).sum()),
        "supported_horizons": ["24h"],
        "unsupported_horizons": {
            "1h": "Dataset is a once-daily snapshot series; <=1.5h pairs account for <0.01% of observations.",
            "6h": "Dataset is a once-daily snapshot series; 5-7h pairs account for ~0.11% of observations.",
        },
    }

    manifest = {
        "cleaning_version": "v1.0.0",
        "generated_at_utc": datetime.now(timezone.utc).isoformat(),
        "input_rows": initial_rows,
        "input_columns": initial_cols,
        "output_rows": int(len(df)),
        "output_columns": int(len(df.columns)),
        "invalid_timestamp_rows_dropped": invalid_timestamp_rows,
        "exact_duplicate_rows": exact_dups,
        "business_key_duplicates_removed": key_dups_removed,
        "dropped_imperial_columns": dropped_imperial,
        "sentinel_and_implausible_nullified": sentinel_conversions,
        "eligibility_criteria": {
            "min_unique_days": MIN_ELIGIBLE_UNIQUE_DAYS,
            "min_coverage_ratio": MIN_ELIGIBLE_COVERAGE_RATIO,
            "median_interval_hours_range": [MIN_MEDIAN_INTERVAL_HOURS, MAX_MEDIAN_INTERVAL_HOURS],
        },
        "total_cities": int(len(city_eval_df)),
        "eligible_cities_count": int(len(eligible_set)),
        "excluded_cities_count": int(len(city_eval_df) - len(eligible_set)),
        "eligible_rows_count": int(df["is_eligible_city"].sum()),
        "horizon_feasibility": horizon_feasibility,
        "excluded_cities_sample": (
            city_eval_df.loc[~city_eval_df["is_eligible_for_forecasting"]]
            .sort_values("unique_local_dates")
            .head(20)
            .astype(object)
            .where(lambda x: pd.notna(x), None)
            .to_dict(orient="records")
        ),
    }

    # Drop temporary local_dt column before serializing string ISO timestamps
    df["timestamp_utc"] = df["timestamp_utc"].dt.strftime("%Y-%m-%dT%H:%M:%SZ")
    df = df.drop(columns=["local_dt"])

    return df, manifest


def run_cleaning_pipeline(
    raw_csv: Path = DEFAULT_RAW_CSV,
    raw_manifest_path: Path = DEFAULT_RAW_MANIFEST,
    output_csv: Path = DEFAULT_PROCESSED_CSV,
    output_manifest: Path = DEFAULT_CLEANING_MANIFEST,
) -> tuple[pd.DataFrame, dict[str, Any]]:
    if not raw_csv.is_file():
        raise FileNotFoundError(f"Raw dataset missing at {raw_csv}")

    raw_sha256 = compute_sha256(raw_csv)
    if raw_manifest_path.is_file():
        expected = json.loads(raw_manifest_path.read_text(encoding="utf-8")).get("sha256")
        if expected and expected != raw_sha256:
            raise RuntimeError(f"Raw CSV SHA-256 mismatch! Expected {expected}, found {raw_sha256}")

    raw_df = pd.read_csv(raw_csv, low_memory=False)
    cleaned_df, manifest = clean_weather_dataframe(raw_df)

    output_csv.parent.mkdir(parents=True, exist_ok=True)
    cleaned_df.to_csv(output_csv, index=False)

    manifest["raw_dataset_sha256"] = raw_sha256
    manifest["cleaned_dataset_path"] = str(output_csv)
    manifest["cleaned_dataset_sha256"] = compute_sha256(output_csv)
    output_manifest.write_text(json.dumps(manifest, indent=2, allow_nan=False), encoding="utf-8")

    return cleaned_df, manifest


def main() -> None:
    parser = argparse.ArgumentParser(description="Generate cleaned versioned weather dataset.")
    parser.add_argument("--raw", type=Path, default=DEFAULT_RAW_CSV)
    parser.add_argument("--out", type=Path, default=DEFAULT_PROCESSED_CSV)
    parser.add_argument("--manifest", type=Path, default=DEFAULT_CLEANING_MANIFEST)
    args = parser.parse_args()

    df, manifest = run_cleaning_pipeline(raw_csv=args.raw, output_csv=args.out, output_manifest=args.manifest)
    print(
        f"Cleaned {manifest['input_rows']:,} -> {len(df):,} rows ({manifest['output_columns']} cols); "
        f"eligible cities: {manifest['eligible_cities_count']}/{manifest['total_cities']} "
        f"({manifest['eligible_rows_count']:,} rows). Manifest: {args.manifest}"
    )


if __name__ == "__main__":
    main()
