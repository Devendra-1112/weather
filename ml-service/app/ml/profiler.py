"""Read-only dataset profiler and temporal audit for GlobalWeatherRepository.csv.

Strictly preserves the raw CSV without mutation and computes empirical statistics
only from observed data—never fabricating records, gaps, or metrics.
"""

from __future__ import annotations

import argparse
import hashlib
import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

import numpy as np
import pandas as pd

DEFAULT_RAW_CSV = Path(__file__).resolve().parents[3] / "data" / "raw" / "GlobalWeatherRepository.csv"
DEFAULT_JSON_REPORT = Path(__file__).resolve().parents[3] / "reports" / "dataset_profile.json"
DEFAULT_MD_REPORT = Path(__file__).resolve().parents[3] / "reports" / "dataset_profiling_summary.md"

IMPERIAL_UNIT_DUPLICATES = {
    "temperature_fahrenheit": "temperature_celsius",
    "wind_mph": "wind_kph",
    "gust_mph": "gust_kph",
    "pressure_in": "pressure_mb",
    "precip_in": "precip_mm",
    "visibility_miles": "visibility_km",
}


def compute_sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def _infer_semantic_type(series: pd.Series, col_name: str) -> str:
    lowered = col_name.lower()
    if "epoch" in lowered or "last_updated" in lowered:
        return "timestamp"
    if lowered in {"latitude", "longitude"}:
        return "coordinate"
    if pd.api.types.is_numeric_dtype(series):
        return "numeric"
    if series.nunique(dropna=True) <= 25:
        return "categorical"
    return "text_or_time_string"


def _profile_columns(df: pd.DataFrame) -> list[dict[str, Any]]:
    row_count = len(df)
    columns_info: list[dict[str, Any]] = []
    for col in df.columns:
        series = df[col]
        null_count = int(series.isna().sum())
        missing_pct = round((null_count / row_count) * 100.0, 4) if row_count else 0.0
        samples = [
            v.item() if hasattr(v, "item") else str(v)
            for v in series.dropna().head(3).tolist()
        ]
        columns_info.append(
            {
                "name": col,
                "pandas_dtype": str(series.dtype),
                "semantic_type": _infer_semantic_type(series, col),
                "non_null_count": int(series.notna().sum()),
                "missing_count": null_count,
                "missing_pct": missing_pct,
                "unique_count": int(series.nunique(dropna=True)),
                "sample_values": samples,
            }
        )
    return columns_info


def _profile_duplicates(df: pd.DataFrame) -> dict[str, Any]:
    results: dict[str, Any] = {
        "exact_duplicate_rows": int(df.duplicated().sum()),
    }
    key_sets = {
        "duplicate_country_location_epoch": ["country", "location_name", "last_updated_epoch"],
        "duplicate_country_location_last_updated": ["country", "location_name", "last_updated"],
        "duplicate_coords_epoch": ["latitude", "longitude", "last_updated_epoch"],
    }
    for label, cols in key_sets.items():
        if all(c in df.columns for c in cols):
            results[label] = int(df.duplicated(subset=cols).sum())
        else:
            results[label] = None
    return results


def _profile_numeric_outliers(df: pd.DataFrame) -> dict[str, Any]:
    numeric_cols = [
        c
        for c in df.select_dtypes(include=[np.number]).columns
        if c not in {"last_updated_epoch", "latitude", "longitude"}
    ]
    outlier_report: dict[str, Any] = {}
    for col in numeric_cols:
        series = df[col].dropna()
        if series.empty:
            continue
        q1 = float(series.quantile(0.25))
        median = float(series.quantile(0.50))
        q3 = float(series.quantile(0.75))
        iqr = q3 - q1
        lower_fence = q1 - 1.5 * iqr
        upper_fence = q3 + 1.5 * iqr
        outlier_mask = (series < lower_fence) | (series > upper_fence)
        outlier_count = int(outlier_mask.sum())
        outlier_report[col] = {
            "count": int(len(series)),
            "min": round(float(series.min()), 4),
            "p01": round(float(series.quantile(0.01)), 4),
            "q1": round(q1, 4),
            "median": round(median, 4),
            "mean": round(float(series.mean()), 4),
            "std": round(float(series.std(ddof=1)) if len(series) > 1 else 0.0, 4),
            "q3": round(q3, 4),
            "p99": round(float(series.quantile(0.99)), 4),
            "max": round(float(series.max()), 4),
            "iqr": round(iqr, 4),
            "lower_tukey_fence": round(lower_fence, 4),
            "upper_tukey_fence": round(upper_fence, 4),
            "tukey_outlier_count": outlier_count,
            "tukey_outlier_pct": round((outlier_count / len(series)) * 100.0, 4),
        }

    domain_checks: dict[str, int] = {}
    check_rules = {
        "humidity_out_of_0_100": lambda d: (d["humidity"] < 0) | (d["humidity"] > 100),
        "negative_precip_mm": lambda d: d["precip_mm"] < 0,
        "negative_wind_kph": lambda d: d["wind_kph"] < 0,
        "extreme_wind_kph_over_450": lambda d: d["wind_kph"] > 450,
        "negative_uv_index": lambda d: d["uv_index"] < 0,
        "extreme_pressure_mb_outside_850_1090": lambda d: (d["pressure_mb"] < 850) | (d["pressure_mb"] > 1090),
        "extreme_temperature_c_outside_m90_60": lambda d: (d["temperature_celsius"] < -90) | (d["temperature_celsius"] > 60),
        "negative_co": lambda d: d["air_quality_Carbon_Monoxide"] < 0,
        "negative_so2": lambda d: d["air_quality_Sulphur_dioxide"] < 0,
        "negative_pm2_5": lambda d: d["air_quality_PM2.5"] < 0,
        "negative_pm10": lambda d: d["air_quality_PM10"] < 0,
    }
    col_map = {
        "humidity_out_of_0_100": "humidity",
        "negative_precip_mm": "precip_mm",
        "negative_wind_kph": "wind_kph",
        "extreme_wind_kph_over_450": "wind_kph",
        "negative_uv_index": "uv_index",
        "extreme_pressure_mb_outside_850_1090": "pressure_mb",
        "extreme_temperature_c_outside_m90_60": "temperature_celsius",
        "negative_co": "air_quality_Carbon_Monoxide",
        "negative_so2": "air_quality_Sulphur_dioxide",
        "negative_pm2_5": "air_quality_PM2.5",
        "negative_pm10": "air_quality_PM10",
    }
    for check_name, fn in check_rules.items():
        req_col = col_map[check_name]
        if req_col in df.columns:
            domain_checks[check_name] = int(fn(df).fillna(False).sum())

    return {
        "numeric_features": outlier_report,
        "domain_sanity_violations": domain_checks,
    }


def _investigate_timestamps(df: pd.DataFrame) -> dict[str, Any]:
    has_last_updated = "last_updated" in df.columns
    has_epoch = "last_updated_epoch" in df.columns
    has_lastupdated_no_underscore = "lastupdated" in df.columns

    audit: dict[str, Any] = {
        "has_last_updated_column": has_last_updated,
        "has_last_updated_epoch_column": has_epoch,
        "has_lastupdated_without_underscore": has_lastupdated_no_underscore,
    }
    if not has_last_updated and not has_epoch:
        return audit

    parsed_local = (
        pd.to_datetime(df["last_updated"], errors="coerce") if has_last_updated else pd.Series(dtype="datetime64[ns]")
    )
    parsed_epoch_utc = (
        pd.to_datetime(df["last_updated_epoch"], unit="s", utc=True, errors="coerce")
        if has_epoch
        else pd.Series(dtype="datetime64[ns, UTC]")
    )

    if has_last_updated:
        audit["last_updated_parseable_count"] = int(parsed_local.notna().sum())
        audit["last_updated_unparseable_count"] = int(parsed_local.isna().sum())
    if has_epoch:
        audit["last_updated_epoch_parseable_count"] = int(parsed_epoch_utc.notna().sum())
        audit["last_updated_epoch_unparseable_count"] = int(parsed_epoch_utc.isna().sum())

    if has_epoch and parsed_epoch_utc.notna().any():
        min_utc = parsed_epoch_utc.min()
        max_utc = parsed_epoch_utc.max()
        audit["utc_min"] = min_utc.isoformat()
        audit["utc_max"] = max_utc.isoformat()
        audit["utc_calendar_span_days"] = int((max_utc - min_utc).days)
        audit["unique_utc_dates"] = int(parsed_epoch_utc.dt.date.nunique())
    elif has_last_updated and parsed_local.notna().any():
        min_loc = parsed_local.min()
        max_loc = parsed_local.max()
        audit["local_min"] = min_loc.isoformat()
        audit["local_max"] = max_loc.isoformat()
        audit["local_calendar_span_days"] = int((max_loc - min_loc).days)

    if has_last_updated and parsed_local.notna().any():
        audit["unique_local_dates"] = int(parsed_local.dt.date.nunique())
        hour_counts = parsed_local.dt.hour.value_counts().sort_index()
        audit["local_snapshot_hour_distribution"] = {int(k): int(v) for k, v in hour_counts.items()}

    # Verify whether epoch + timezone agrees with last_updated local string (vectorized per timezone)
    if has_last_updated and has_epoch and "timezone" in df.columns:
        valid_mask = parsed_epoch_utc.notna() & parsed_local.notna() & df["timezone"].notna()
        matched = 0
        mismatched = 0
        invalid_tz = 0
        abs_diff_chunks: list[np.ndarray] = []

        valid_df = pd.DataFrame(
            {
                "epoch_utc": parsed_epoch_utc[valid_mask],
                "local_ts": parsed_local[valid_mask],
                "timezone": df.loc[valid_mask, "timezone"].astype(str),
            }
        )
        for tz_str, grp in valid_df.groupby("timezone", sort=False):
            try:
                zi = ZoneInfo(str(tz_str))
            except ZoneInfoNotFoundError:
                invalid_tz += int(len(grp))
                continue
            expected_local = grp["epoch_utc"].dt.tz_convert(zi).dt.tz_localize(None)
            diff_min = (expected_local - grp["local_ts"]).abs().dt.total_seconds().to_numpy() / 60.0
            abs_diff_chunks.append(diff_min)
            matched += int((diff_min <= 1.0).sum())
            mismatched += int((diff_min > 1.0).sum())

        all_diffs = np.concatenate(abs_diff_chunks) if abs_diff_chunks else np.array([], dtype=float)
        audit["timezone_consistency"] = {
            "matched_within_1min": matched,
            "mismatched_over_1min": mismatched,
            "invalid_timezone_rows": invalid_tz,
            "median_abs_diff_minutes": round(float(np.median(all_diffs)), 2) if all_diffs.size else None,
        }

    return audit


def _profile_geography_and_per_city_temporal(df: pd.DataFrame) -> dict[str, Any]:
    geo: dict[str, Any] = {
        "unique_countries": int(df["country"].nunique(dropna=True)) if "country" in df.columns else None,
        "unique_location_names": int(df["location_name"].nunique(dropna=True)) if "location_name" in df.columns else None,
    }
    if {"country", "location_name"}.issubset(df.columns):
        geo["unique_country_location_pairs"] = int(
            df[["country", "location_name"]].dropna().drop_duplicates().shape[0]
        )
    if {"latitude", "longitude"}.issubset(df.columns):
        geo["unique_coordinate_pairs"] = int(
            df[["latitude", "longitude"]].dropna().drop_duplicates().shape[0]
        )
    if {"country", "location_name", "latitude", "longitude"}.issubset(df.columns):
        coord_counts = df.groupby(["country", "location_name"], dropna=True)[["latitude", "longitude"]].nunique()
        unstable = coord_counts[(coord_counts["latitude"] > 1) | (coord_counts["longitude"] > 1)]
        geo["cities_with_changing_coordinates"] = int(len(unstable))

    # Per-city temporal coverage & gap audit
    if not {"location_name"}.issubset(df.columns) or (
        "last_updated" not in df.columns and "last_updated_epoch" not in df.columns
    ):
        return {"geography": geo, "per_city_temporal": None}

    work = df.copy()
    if "last_updated" in work.columns:
        work["_dt"] = pd.to_datetime(work["last_updated"], errors="coerce")
    else:
        work["_dt"] = pd.to_datetime(work["last_updated_epoch"], unit="s", utc=True, errors="coerce").dt.tz_localize(None)

    work = work[work["_dt"].notna()].copy()
    work["_date"] = work["_dt"].dt.normalize()
    work["_hour"] = work["_dt"].dt.hour

    if "last_updated_epoch" in work.columns:
        work["_epoch"] = pd.to_numeric(work["last_updated_epoch"], errors="coerce")
    else:
        work["_epoch"] = (work["_dt"] - pd.Timestamp("1970-01-01")) // pd.Timedelta("1s")

    group_cols = ["country", "location_name"] if "country" in work.columns else ["location_name"]

    city_rows: list[dict[str, Any]] = []
    for key, grp in work.groupby(group_cols, dropna=True):
        if isinstance(key, tuple):
            label = " / ".join(str(part) for part in key)
        else:
            label = str(key)
        obs_count = int(len(grp))
        unique_dates = grp["_date"].drop_duplicates().sort_values()
        n_unique_dates = int(len(unique_dates))
        first_date = unique_dates.iloc[0]
        last_date = unique_dates.iloc[-1]
        span_days = int((last_date - first_date).days)
        expected_days = span_days + 1
        missing_days = max(0, expected_days - n_unique_dates)
        coverage_ratio = round(n_unique_dates / expected_days, 4) if expected_days > 0 else 0.0

        day_diffs = unique_dates.diff().dt.days.dropna()
        gap_events = int((day_diffs > 1).sum())
        max_gap_days = int(day_diffs.max() - 1) if not day_diffs.empty and day_diffs.max() > 1 else 0

        epochs = grp["_epoch"].dropna().sort_values()
        epoch_diffs_hours = epochs.diff().dropna() / 3600.0
        median_interval_hours = (
            round(float(epoch_diffs_hours.median()), 2) if not epoch_diffs_hours.empty else None
        )

        city_rows.append(
            {
                "city_key": label,
                "observation_count": obs_count,
                "unique_local_dates": n_unique_dates,
                "first_date": first_date.strftime("%Y-%m-%d"),
                "last_date": last_date.strftime("%Y-%m-%d"),
                "calendar_span_days": span_days,
                "missing_days_count": missing_days,
                "coverage_ratio": coverage_ratio,
                "gap_event_count": gap_events,
                "max_gap_days": max_gap_days,
                "median_interval_hours": median_interval_hours,
                "unique_snapshot_hours": int(grp["_hour"].nunique()),
            }
        )

    city_df = pd.DataFrame(city_rows)
    if city_df.empty:
        return {"geography": geo, "per_city_temporal": None}

    summary = {
        "total_profiled_cities": int(len(city_df)),
        "observations_per_city": {
            "min": int(city_df["observation_count"].min()),
            "p10": round(float(city_df["observation_count"].quantile(0.10)), 2),
            "q1": round(float(city_df["observation_count"].quantile(0.25)), 2),
            "median": round(float(city_df["observation_count"].median()), 2),
            "mean": round(float(city_df["observation_count"].mean()), 2),
            "q3": round(float(city_df["observation_count"].quantile(0.75)), 2),
            "p90": round(float(city_df["observation_count"].quantile(0.90)), 2),
            "max": int(city_df["observation_count"].max()),
        },
        "unique_dates_per_city": {
            "min": int(city_df["unique_local_dates"].min()),
            "median": round(float(city_df["unique_local_dates"].median()), 2),
            "mean": round(float(city_df["unique_local_dates"].mean()), 2),
            "max": int(city_df["unique_local_dates"].max()),
        },
        "cities_meeting_depth_thresholds": {
            "ge_7_days": int((city_df["unique_local_dates"] >= 7).sum()),
            "ge_30_days": int((city_df["unique_local_dates"] >= 30).sum()),
            "ge_90_days": int((city_df["unique_local_dates"] >= 90).sum()),
            "ge_180_days": int((city_df["unique_local_dates"] >= 180).sum()),
            "ge_365_days": int((city_df["unique_local_dates"] >= 365).sum()),
        },
        "gap_statistics": {
            "cities_with_zero_missing_days": int((city_df["missing_days_count"] == 0).sum()),
            "cities_with_at_least_one_gap": int((city_df["gap_event_count"] > 0).sum()),
            "median_coverage_ratio": round(float(city_df["coverage_ratio"].median()), 4),
            "median_max_gap_days": round(float(city_df["max_gap_days"].median()), 2),
            "worst_max_gap_days": int(city_df["max_gap_days"].max()),
            "median_interval_hours_across_cities": (
                round(float(city_df["median_interval_hours"].dropna().median()), 2)
                if city_df["median_interval_hours"].notna().any()
                else None
            ),
            "median_unique_snapshot_hours_per_city": round(
                float(city_df["unique_snapshot_hours"].median()), 2
            ),
        },
        "top_10_cities_by_observations": (
            city_df.sort_values(["observation_count", "city_key"], ascending=[False, True])
            .head(10)
            .astype(object)
            .where(lambda x: pd.notna(x), None)
            .to_dict(orient="records")
        ),
        "bottom_10_cities_by_observations": (
            city_df.sort_values(["observation_count", "city_key"], ascending=[True, True])
            .head(10)
            .astype(object)
            .where(lambda x: pd.notna(x), None)
            .to_dict(orient="records")
        ),
    }

    return {"geography": geo, "per_city_temporal": summary}


def _assess_forecasting_feasibility(
    timestamp_audit: dict[str, Any],
    temporal_summary: dict[str, Any] | None,
) -> dict[str, Any]:
    if not temporal_summary:
        return {
            "verdict": "NOT_FEASIBLE",
            "reason": "Missing valid per-city timestamp history.",
            "recommended_strategies": [],
        }

    total_cities = temporal_summary["total_profiled_cities"]
    median_dates = temporal_summary["unique_dates_per_city"]["median"]
    ge_90 = temporal_summary["cities_meeting_depth_thresholds"]["ge_90_days"]
    ge_30 = temporal_summary["cities_meeting_depth_thresholds"]["ge_30_days"]
    zero_gap_cities = temporal_summary["gap_statistics"]["cities_with_zero_missing_days"]
    median_coverage = temporal_summary["gap_statistics"]["median_coverage_ratio"]
    median_hours_per_city = temporal_summary["gap_statistics"]["median_unique_snapshot_hours_per_city"]

    caveats: list[str] = []
    if zero_gap_cities < total_cities * 0.5:
        caveats.append(
            f"Only {zero_gap_cities}/{total_cities} cities have zero missing calendar days; "
            "classical ARIMA/SARIMAX cannot run blindly across unverified raw city series without "
            "gap handling or filtering to contiguous subsets."
        )
    if median_hours_per_city > 2:
        caveats.append(
            f"Median city observations span {median_hours_per_city} distinct local snapshot hours, "
            "introducing diurnal temperature variance unless local hour-of-day is modeled."
        )

    if median_dates >= 90 and ge_90 >= max(10, int(0.5 * total_cities)) and median_coverage >= 0.8:
        verdict = "FEASIBLE_WITH_CONTIGUITY_AND_HOUR_CONTROLS"
        summary = (
            f"Genuine daily-scale per-city forecasting is feasible for well-covered cities "
            f"({ge_90}/{total_cities} cities have >= 90 unique dates; median coverage ratio={median_coverage}), "
            "provided missing-day gaps and varying snapshot hours are handled explicitly without fabricating data."
        )
    elif ge_30 >= 5:
        verdict = "PARTIALLY_FEASIBLE_PANEL_OR_SUBSET_ONLY"
        summary = (
            f"Uniform per-city univariate series modeling across all {total_cities} locations is NOT reliable "
            f"(median unique dates={median_dates}, median coverage={median_coverage}); restrict univariate time-series "
            f"baselines to dense contiguous cities and prefer global panel models with explicit lag availability flags."
        )
    else:
        verdict = "INSUFFICIENT_TEMPORAL_DEPTH_FOR_TIME_SERIES"
        summary = (
            f"Insufficient temporal depth per city (median unique dates={median_dates}). "
            "Per-city time-series forecasting is NOT statistically justified; treat as cross-sectional atmospheric modeling only."
        )

    return {
        "verdict": verdict,
        "summary": summary,
        "caveats": caveats,
        "criteria_observed": {
            "total_profiled_cities": total_cities,
            "median_unique_dates_per_city": median_dates,
            "cities_ge_30_dates": ge_30,
            "cities_ge_90_dates": ge_90,
            "zero_gap_cities": zero_gap_cities,
            "median_coverage_ratio": median_coverage,
            "utc_span_days": timestamp_audit.get("utc_calendar_span_days"),
        },
    }


def _analyze_targets_and_leakage(df: pd.DataFrame) -> dict[str, Any]:
    available_cols = set(df.columns)
    targets = [
        {
            "target": col,
            "present": col in available_cols,
            "task": desc,
        }
        for col, desc in [
            ("temperature_celsius", "Next-day or lead-horizon temperature forecasting (primary regression target)"),
            ("feels_like_celsius", "Apparent thermal comfort estimation (secondary regression target)"),
            ("precip_mm", "Precipitation amount / rain occurrence risk (zero-inflated regression/classification)"),
            ("air_quality_PM2.5", "Particulate matter pollution analysis & forecasting"),
            ("air_quality_us-epa-index", "Ordinal/categorical air quality severity classification"),
        ]
    ]

    found_unit_dupes = {
        imp: met for imp, met in IMPERIAL_UNIT_DUPLICATES.items() if imp in available_cols and met in available_cols
    }

    leakage_risks = [
        {
            "risk": "Unit-duplicate columns",
            "severity": "CRITICAL",
            "columns_detected": found_unit_dupes,
            "mitigation": "Drop imperial unit duplicates before modeling temperature_celsius, wind_kph, pressure_mb, precip_mm, or visibility_km.",
        },
        {
            "risk": "Contemporaneous same-timestamp targets/proxies",
            "severity": "HIGH",
            "columns_detected": [
                c
                for c in ["feels_like_celsius", "condition_text", "humidity", "cloud", "pressure_mb", "uv_index"]
                if c in available_cols
            ],
            "mitigation": "For true t+1 forecasting, shift predictor features strictly to <= t (lagged observations) rather than using same-day t+1 measurements.",
        },
        {
            "risk": "Random train/test split temporal leakage",
            "severity": "CRITICAL",
            "columns_detected": ["last_updated_epoch", "last_updated", "country", "location_name"],
            "mitigation": "Never use random shuffled splits; enforce chronological cutoff splits on last_updated_epoch across all cities.",
        },
        {
            "risk": "Global preprocessing statistics leakage",
            "severity": "MEDIUM",
            "columns_detected": ["all numeric & imputed features"],
            "mitigation": "Fit scalers, imputers, and encoders exclusively on the chronological training partition.",
        },
    ]

    return {
        "candidate_targets": targets,
        "data_leakage_risks": leakage_risks,
    }


def profile_dataset(csv_path: Path = DEFAULT_RAW_CSV) -> dict[str, Any]:
    if not csv_path.is_file():
        raise FileNotFoundError(
            f"Raw dataset not found at {csv_path}. Acquire the unmodified Kaggle CSV before profiling."
        )

    size_bytes = csv_path.stat().st_size
    sha256 = compute_sha256(csv_path)
    df = pd.read_csv(csv_path, low_memory=False)

    columns_info = _profile_columns(df)
    missing_summary = {
        "total_cells": int(df.shape[0] * df.shape[1]),
        "total_missing_cells": int(df.isna().sum().sum()),
        "total_missing_pct": round((float(df.isna().sum().sum()) / max(1, df.shape[0] * df.shape[1])) * 100.0, 4),
        "columns_with_missing": [
            {"column": c["name"], "missing_count": c["missing_count"], "missing_pct": c["missing_pct"]}
            for c in columns_info
            if c["missing_count"] > 0
        ],
    }

    duplicates = _profile_duplicates(df)
    outliers = _profile_numeric_outliers(df)
    timestamp_audit = _investigate_timestamps(df)
    geo_and_temporal = _profile_geography_and_per_city_temporal(df)
    feasibility = _assess_forecasting_feasibility(
        timestamp_audit, geo_and_temporal["per_city_temporal"]
    )
    targets_and_leakage = _analyze_targets_and_leakage(df)

    return {
        "generated_at_utc": datetime.now(timezone.utc).isoformat(),
        "file_metadata": {
            "file_path": str(csv_path),
            "file_name": csv_path.name,
            "file_size_bytes": size_bytes,
            "file_size_mb": round(size_bytes / (1024 * 1024), 4),
            "sha256": sha256,
            "row_count": int(df.shape[0]),
            "column_count": int(df.shape[1]),
        },
        "columns": columns_info,
        "missing_values": missing_summary,
        "duplicates": duplicates,
        "outliers": outliers,
        "timestamp_investigation": timestamp_audit,
        "geography": geo_and_temporal["geography"],
        "per_city_temporal": geo_and_temporal["per_city_temporal"],
        "time_series_feasibility": feasibility,
        "targets_and_leakage": targets_and_leakage,
    }


def render_markdown_summary(profile: dict[str, Any]) -> str:
    meta = profile["file_metadata"]
    miss = profile["missing_values"]
    dups = profile["duplicates"]
    ts = profile["timestamp_investigation"]
    geo = profile["geography"]
    temp = profile["per_city_temporal"] or {}
    feas = profile["time_series_feasibility"]

    lines = [
        "# Global Weather Repository — Dataset Profiling & `last_updated` Audit",
        "",
        f"Generated: `{profile['generated_at_utc']}`",
        "",
        "## 1. File Integrity & Dimensions",
        f"- **File:** `{meta['file_name']}`",
        f"- **Size:** `{meta['file_size_bytes']:,}` bytes (`{meta['file_size_mb']} MB`)",
        f"- **SHA-256:** `{meta['sha256']}`",
        f"- **Rows:** `{meta['row_count']:,}`",
        f"- **Columns:** `{meta['column_count']}`",
        "",
        "## 2. Geographic & Temporal Coverage",
        f"- **Unique Countries:** `{geo.get('unique_countries')}`",
        f"- **Unique Location Names:** `{geo.get('unique_location_names')}`",
        f"- **Unique (Country, Location) Pairs:** `{geo.get('unique_country_location_pairs')}`",
        f"- **Unique Coordinates:** `{geo.get('unique_coordinate_pairs')}`",
        f"- **Cities with Changing Coordinates:** `{geo.get('cities_with_changing_coordinates')}`",
        f"- **UTC Range (`last_updated_epoch`):** `{ts.get('utc_min')}` to `{ts.get('utc_max')}` (`{ts.get('utc_calendar_span_days')}` calendar days)",
        f"- **`last_updated` vs `last_updated_epoch` TZ Match:** `{ts.get('timezone_consistency')}`",
        "",
        "## 3. Missing Values & Duplicates",
        f"- **Total Missing Cells:** `{miss['total_missing_cells']:,}` (`{miss['total_missing_pct']}%`)",
        f"- **Exact Row Duplicates:** `{dups['exact_duplicate_rows']:,}`",
        f"- **Duplicate `(country, location_name, last_updated_epoch)`:** `{dups['duplicate_country_location_epoch']}`",
        f"- **Duplicate `(country, location_name, last_updated)`:** `{dups['duplicate_country_location_last_updated']}`",
        "",
        "## 4. Per-City Observation Depth & Gaps",
        f"- **Profiled Cities:** `{temp.get('total_profiled_cities')}`",
        f"- **Observations per City:** `{temp.get('observations_per_city')}`",
        f"- **Depth Thresholds:** `{temp.get('cities_meeting_depth_thresholds')}`",
        f"- **Gap Statistics:** `{temp.get('gap_statistics')}`",
        "",
        "## 5. Time-Series Forecasting Feasibility Verdict",
        f"- **Verdict:** **{feas.get('verdict')}**",
        f"- **Summary:** {feas.get('summary')}",
        "",
        "### Caveats",
    ]
    for c in feas.get("caveats", []):
        lines.append(f"- {c}")

    lines.extend(["", "## 6. Domain Sanity & Sensor Sentinel Checks"])
    for check_name, count in profile["outliers"].get("domain_sanity_violations", {}).items():
        lines.append(f"- `{check_name}`: `{count:,}` rows")

    lines.extend(["", "## 7. Column Schema & Missingness", "", "| Column | Dtype | Semantic Type | Missing % | Unique |", "| --- | --- | --- | ---: | ---: |"])
    for col in profile["columns"]:
        lines.append(
            f"| `{col['name']}` | `{col['pandas_dtype']}` | `{col['semantic_type']}` | {col['missing_pct']}% | {col['unique_count']} |"
        )

    lines.extend(["", "## 8. Data Leakage Risks & Mitigations"])
    for risk in profile["targets_and_leakage"]["data_leakage_risks"]:
        lines.append(f"- **[{risk['severity']}] {risk['risk']}**: {risk['mitigation']}")

    return "\n".join(lines) + "\n"


def generate_reports(
    csv_path: Path = DEFAULT_RAW_CSV,
    json_out: Path = DEFAULT_JSON_REPORT,
    md_out: Path = DEFAULT_MD_REPORT,
) -> dict[str, Any]:
    profile = profile_dataset(csv_path)
    json_out.parent.mkdir(parents=True, exist_ok=True)
    md_out.parent.mkdir(parents=True, exist_ok=True)
    json_out.write_text(json.dumps(profile, indent=2, allow_nan=False), encoding="utf-8")
    md_out.write_text(render_markdown_summary(profile), encoding="utf-8")
    return profile


def main() -> None:
    parser = argparse.ArgumentParser(description="Profile raw GlobalWeatherRepository.csv read-only.")
    parser.add_argument("--csv", type=Path, default=DEFAULT_RAW_CSV)
    parser.add_argument("--json-out", type=Path, default=DEFAULT_JSON_REPORT)
    parser.add_argument("--md-out", type=Path, default=DEFAULT_MD_REPORT)
    args = parser.parse_args()

    profile = generate_reports(args.csv, args.json_out, args.md_out)
    print(
        f"Profiled {profile['file_metadata']['row_count']:,} rows x "
        f"{profile['file_metadata']['column_count']} columns -> {args.json_out} & {args.md_out}"
    )


if __name__ == "__main__":
    main()
