"""Advanced historical weather analytics from verified cleaned observations."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd

from app.ml.cleaner import DEFAULT_PROCESSED_CSV

REPO_ROOT = Path(__file__).resolve().parents[3]
DEFAULT_ANOMALY_SUMMARY = REPO_ROOT / "reports" / "anomaly_summary.json"

ALLOWED_TREND_VARIABLES = {
    "temperature_celsius",
    "feels_like_celsius",
    "humidity",
    "wind_kph",
    "precip_mm",
    "pressure_mb",
    "air_quality_PM2.5",
    "air_quality_Ozone",
}

SHORT_TERM_CAVEAT = (
    "Observed trends reflect the available dataset span (~2.4 years: 2024-05 to 2026-10) "
    "and capture short-term seasonal/inter-annual variability; they do NOT establish long-term climate change."
)


def _season_label(month: int, latitude: float) -> str:
    if latitude >= 0:
        if month in (12, 1, 2):
            return "Winter (DJF)"
        if month in (3, 4, 5):
            return "Spring (MAM)"
        if month in (6, 7, 8):
            return "Summer (JJA)"
        return "Autumn (SON)"
    if month in (12, 1, 2):
        return "Summer (DJF)"
    if month in (3, 4, 5):
        return "Autumn (MAM)"
    if month in (6, 7, 8):
        return "Winter (JJA)"
    return "Spring (SON)"


def compute_weather_trends(
    cleaned_df: pd.DataFrame,
    variable: str = "temperature_celsius",
    city_query: str | None = None,
    anomaly_summary_path: Path = DEFAULT_ANOMALY_SUMMARY,
) -> dict[str, Any]:
    if variable not in ALLOWED_TREND_VARIABLES:
        raise ValueError(
            f"Unsupported analytics variable '{variable}'. Choose from: {sorted(ALLOWED_TREND_VARIABLES)}"
        )

    work = cleaned_df.copy()
    if "is_eligible_city" in work.columns:
        work = work[work["is_eligible_city"].astype(bool)].copy()

    scope_label = "Global Eligible Cities"
    matched_city: dict[str, Any] | None = None

    if city_query:
        q = city_query.strip().lower()
        city_matches = work[
            work["location_name"].astype(str).str.lower().eq(q)
            | work["city_id"].astype(str).str.lower().eq(q)
            | work["city_id"].astype(str).str.lower().str.contains(q, regex=False)
        ]
        if city_matches.empty:
            raise KeyError(f"No eligible city matched '{city_query}' in cleaned dataset.")
        first_city_id = str(city_matches["city_id"].iloc[0])
        work = work[work["city_id"] == first_city_id].copy()
        scope_label = first_city_id
        matched_city = {
            "city_id": first_city_id,
            "country": str(work["country"].iloc[0]),
            "location_name": str(work["location_name"].iloc[0]),
            "latitude": round(float(work["canonical_latitude"].iloc[0]), 4),
            "longitude": round(float(work["canonical_longitude"].iloc[0]), 4),
        }

    valid = work[work[variable].notna()].sort_values("last_updated_epoch").copy()
    if valid.empty:
        raise ValueError(f"No non-null observations for variable '{variable}' in '{scope_label}'.")

    dt_series = pd.to_datetime(valid["local_date"])
    valid["year_month"] = dt_series.dt.strftime("%Y-%m")
    valid["month_num"] = dt_series.dt.month
    valid["season"] = [
        _season_label(int(m), float(lat))
        for m, lat in zip(valid["month_num"], valid["canonical_latitude"])
    ]

    first_date = str(valid["local_date"].min())
    last_date = str(valid["local_date"].max())
    span_days = max(1, (pd.Timestamp(last_date) - pd.Timestamp(first_date)).days + 1)
    unique_days = int(valid["local_date"].nunique())

    # Monthly series
    monthly_df = (
        valid.groupby("year_month", sort=True)[variable]
        .agg(count="count", mean="mean", min="min", max="max")
        .reset_index()
    )
    monthly_series = [
        {
            "year_month": str(r["year_month"]),
            "sample_count": int(r["count"]),
            "mean": round(float(r["mean"]), 3),
            "min": round(float(r["min"]), 3),
            "max": round(float(r["max"]), 3),
        }
        for _, r in monthly_df.iterrows()
    ]

    # Seasonal breakdown
    seasonal_df = (
        valid.groupby("season", sort=True)[variable]
        .agg(count="count", mean="mean", std="std", min="min", max="max")
        .reset_index()
    )
    seasonal_summary = [
        {
            "season": str(r["season"]),
            "sample_count": int(r["count"]),
            "mean": round(float(r["mean"]), 3),
            "std": round(float(r["std"]), 3) if pd.notna(r["std"]) else 0.0,
            "min": round(float(r["min"]), 3),
            "max": round(float(r["max"]), 3),
        }
        for _, r in seasonal_df.iterrows()
    ]

    # Simple OLS trend slope in units per year
    years_elapsed = (
        (valid["last_updated_epoch"].to_numpy(dtype=float) - float(valid["last_updated_epoch"].min()))
        / (365.25 * 86400.0)
    )
    y_vals = valid[variable].to_numpy(dtype=float)
    slope_per_year = float(np.polyfit(years_elapsed, y_vals, 1)[0]) if len(y_vals) >= 10 and np.ptp(years_elapsed) > 0.1 else None

    # Air quality vs weather correlation (when looking at dataset level or city level)
    corr_cols = [
        c
        for c in ["temperature_celsius", "humidity", "wind_kph", "pressure_mb", "precip_mm", "air_quality_PM2.5", "air_quality_Ozone"]
        if c in valid.columns
    ]
    aq_corr: dict[str, float] = {}
    if "air_quality_PM2.5" in corr_cols and len(valid) >= 20:
        sub_corr = valid[corr_cols].corr(method="spearman")["air_quality_PM2.5"].dropna()
        aq_corr = {k: round(float(v), 4) for k, v in sub_corr.items() if k != "air_quality_PM2.5"}

    anomaly_overview: dict[str, Any] | None = None
    if anomaly_summary_path.is_file():
        anom_json = json.loads(anomaly_summary_path.read_text(encoding="utf-8"))
        anomaly_overview = anom_json.get("counts_by_category")

    return {
        "observation_kind": "historical_observed_dataset",
        "scope": scope_label,
        "matched_city": matched_city,
        "variable": variable,
        "sample_size": int(len(valid)),
        "unique_dates_covered": unique_days,
        "date_range": [first_date, last_date],
        "calendar_span_days": span_days,
        "summary_stats": {
            "mean": round(float(y_vals.mean()), 3),
            "median": round(float(np.median(y_vals)), 3),
            "std": round(float(y_vals.std(ddof=1)) if len(y_vals) > 1 else 0.0, 3),
            "min": round(float(y_vals.min()), 3),
            "max": round(float(y_vals.max()), 3),
            "linear_slope_per_year": round(slope_per_year, 4) if slope_per_year is not None else None,
        },
        "monthly_trends": monthly_series,
        "seasonal_patterns": seasonal_summary,
        "spearman_corr_with_pm2_5": aq_corr,
        "anomaly_summary_counts": anomaly_overview,
        "caveat": SHORT_TERM_CAVEAT,
    }


def compare_cities_historical(
    cleaned_df: pd.DataFrame, city_a: str, city_b: str
) -> dict[str, Any]:
    """Compare verified historical averages & coverages between two cities in the dataset."""
    summaries = []
    for city in (city_a, city_b):
        trend_t = compute_weather_trends(cleaned_df, variable="temperature_celsius", city_query=city)
        trend_p = compute_weather_trends(cleaned_df, variable="precip_mm", city_query=city)
        trend_pm = compute_weather_trends(cleaned_df, variable="air_quality_PM2.5", city_query=city)
        summaries.append(
            {
                "city": trend_t["matched_city"],
                "sample_size": trend_t["sample_size"],
                "date_range": trend_t["date_range"],
                "temperature_c": trend_t["summary_stats"],
                "precip_mm": trend_p["summary_stats"],
                "pm2_5": trend_pm["summary_stats"],
            }
        )
    return {
        "observation_kind": "historical_observed_dataset",
        "cities": summaries,
        "caveat": SHORT_TERM_CAVEAT,
    }
