"""Hourly & daily DataFrame conversion and ML validation helpers for Open-Meteo SDK."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Sequence

import numpy as np
import pandas as pd

from app.weather_sdk.client import OpenMeteoSDKClient, WeatherResponseMetadata


@dataclass(frozen=True)
class WeatherDataValidationReport:
    row_count: int
    column_count: int
    duplicate_timestamps_removed: int
    non_finite_replaced_count: int
    missing_pct_by_column: dict[str, float]
    domain_warnings: list[str]
    is_valid: bool


def extract_hourly_dataframe(response: Any, variable_names: Sequence[str]) -> pd.DataFrame:
    """Convert an Open-Meteo SDK Hourly() block into a pandas DataFrame."""
    hourly = response.Hourly()
    if hourly is None:
        raise ValueError("Response does not contain an Hourly() data block")

    time_index = pd.date_range(
        start=pd.to_datetime(hourly.Time(), unit="s", utc=True),
        end=pd.to_datetime(hourly.TimeEnd(), unit="s", utc=True),
        freq=pd.Timedelta(seconds=hourly.Interval()),
        inclusive="left",
    )

    data: dict[str, Any] = {"timestamp_utc": time_index}
    for idx, name in enumerate(variable_names):
        values = np.asarray(hourly.Variables(idx).ValuesAsNumpy(), dtype=np.float64)
        if len(values) != len(time_index):
            raise ValueError(
                f"Variable '{name}' length ({len(values)}) does not match hourly timestamps ({len(time_index)})"
            )
        data[name] = values

    return pd.DataFrame(data=data)


def extract_daily_dataframe(response: Any, variable_names: Sequence[str]) -> pd.DataFrame:
    """Convert an Open-Meteo SDK Daily() block into a pandas DataFrame."""
    daily = response.Daily()
    if daily is None:
        raise ValueError("Response does not contain a Daily() data block")

    time_index = pd.date_range(
        start=pd.to_datetime(daily.Time(), unit="s", utc=True),
        end=pd.to_datetime(daily.TimeEnd(), unit="s", utc=True),
        freq=pd.Timedelta(seconds=daily.Interval()),
        inclusive="left",
    )

    data: dict[str, Any] = {"date_utc": time_index}
    for idx, name in enumerate(variable_names):
        values = np.asarray(daily.Variables(idx).ValuesAsNumpy(), dtype=np.float64)
        if len(values) != len(time_index):
            raise ValueError(
                f"Variable '{name}' length ({len(values)}) does not match daily dates ({len(time_index)})"
            )
        data[name] = values

    return pd.DataFrame(data=data)


def validate_and_preprocess_weather_df(
    df: pd.DataFrame,
    timestamp_col: str,
    expected_variables: Sequence[str],
) -> tuple[pd.DataFrame, WeatherDataValidationReport]:
    """Validate schema, sanitize non-finite floats, deduplicate timestamps, and sort."""
    if timestamp_col not in df.columns:
        raise ValueError(f"Missing required timestamp column '{timestamp_col}'")
    missing_cols = [col for col in expected_variables if col not in df.columns]
    if missing_cols:
        raise ValueError(f"Missing expected weather variable columns: {missing_cols}")

    work = df.copy()
    work[timestamp_col] = pd.to_datetime(work[timestamp_col], utc=True, errors="coerce")
    work = work[work[timestamp_col].notna()].copy()

    before_dedup = len(work)
    work = work.drop_duplicates(subset=[timestamp_col], keep="first")
    duplicates_removed = before_dedup - len(work)
    work = work.sort_values(timestamp_col).reset_index(drop=True)

    non_finite_count = 0
    for col in expected_variables:
        numeric_series = pd.to_numeric(work[col], errors="coerce")
        inf_mask = np.isinf(numeric_series.to_numpy(dtype=np.float64, na_value=np.nan))
        non_finite_count += int(inf_mask.sum())
        work[col] = numeric_series.replace([np.inf, -np.inf], np.nan)

    row_count = len(work)
    missing_pct = {
        col: round(float(work[col].isna().sum() / row_count) * 100.0, 2) if row_count else 0.0
        for col in expected_variables
    }

    warnings: list[str] = []
    domain_bounds: dict[str, tuple[float, float]] = {
        "temperature_2m": (-95.0, 65.0),
        "temperature_2m_max": (-95.0, 65.0),
        "temperature_2m_min": (-95.0, 65.0),
        "apparent_temperature": (-105.0, 75.0),
        "relative_humidity_2m": (0.0, 100.0),
        "precipitation": (0.0, 2000.0),
        "precipitation_sum": (0.0, 2000.0),
        "wind_speed_10m": (0.0, 450.0),
        "wind_speed_10m_max": (0.0, 450.0),
        "uv_index": (0.0, 20.0),
        "uv_index_max": (0.0, 20.0),
    }
    for col in expected_variables:
        if col in domain_bounds and row_count > 0:
            low, high = domain_bounds[col]
            valid_vals = work[col].dropna()
            bad = int(((valid_vals < low) | (valid_vals > high)).sum())
            if bad > 0:
                warnings.append(f"{col}: {bad} values outside physical range [{low}, {high}]")

    report = WeatherDataValidationReport(
        row_count=row_count,
        column_count=len(work.columns),
        duplicate_timestamps_removed=duplicates_removed,
        non_finite_replaced_count=non_finite_count,
        missing_pct_by_column=missing_pct,
        domain_warnings=warnings,
        is_valid=row_count > 0 and len(warnings) == 0,
    )
    return work, report


def fetch_prepared_forecast_dataframes(
    client: OpenMeteoSDKClient,
    latitude: float,
    longitude: float,
    hourly_variables: Sequence[str],
    daily_variables: Sequence[str],
    forecast_days: int = 5,
    timezone_name: str = "auto",
) -> dict[str, Any]:
    """High-level ML preparation helper: fetch via SDK, convert to DataFrames, and validate."""
    response, metadata = client.fetch_forecast_raw(
        latitude=latitude,
        longitude=longitude,
        hourly_variables=hourly_variables,
        daily_variables=daily_variables,
        forecast_days=forecast_days,
        timezone_name=timezone_name,
    )

    result: dict[str, Any] = {"metadata": metadata}
    if hourly_variables:
        hourly_df = extract_hourly_dataframe(response, hourly_variables)
        clean_hourly, hourly_report = validate_and_preprocess_weather_df(
            hourly_df, "timestamp_utc", hourly_variables
        )
        result["hourly_df"] = clean_hourly
        result["hourly_validation"] = hourly_report

    if daily_variables:
        daily_df = extract_daily_dataframe(response, daily_variables)
        clean_daily, daily_report = validate_and_preprocess_weather_df(
            daily_df, "date_utc", daily_variables
        )
        result["daily_df"] = clean_daily
        result["daily_validation"] = daily_report

    return result


def fetch_prepared_historical_dataframes(
    client: OpenMeteoSDKClient,
    latitude: float,
    longitude: float,
    start_date: str,
    end_date: str,
    hourly_variables: Sequence[str],
    daily_variables: Sequence[str],
    timezone_name: str = "auto",
) -> dict[str, Any]:
    """High-level historical ML preparation helper using Open-Meteo Archive + SDK."""
    response, metadata = client.fetch_historical_raw(
        latitude=latitude,
        longitude=longitude,
        start_date=start_date,
        end_date=end_date,
        hourly_variables=hourly_variables,
        daily_variables=daily_variables,
        timezone_name=timezone_name,
    )

    result: dict[str, Any] = {"metadata": metadata}
    if hourly_variables:
        hourly_df = extract_hourly_dataframe(response, hourly_variables)
        clean_hourly, hourly_report = validate_and_preprocess_weather_df(
            hourly_df, "timestamp_utc", hourly_variables
        )
        result["hourly_df"] = clean_hourly
        result["hourly_validation"] = hourly_report

    if daily_variables:
        daily_df = extract_daily_dataframe(response, daily_variables)
        clean_daily, daily_report = validate_and_preprocess_weather_df(
            daily_df, "date_utc", daily_variables
        )
        result["daily_df"] = clean_daily
        result["daily_validation"] = daily_report

    return result
