import json
from pathlib import Path

import pandas as pd
import pytest

from app.ml.profiler import generate_reports, profile_dataset


def _write_test_fixture_csv(path: Path) -> None:
    rows = [
        {
            "country": "India",
            "location_name": "Vijayawada",
            "latitude": 16.51,
            "longitude": 80.65,
            "timezone": "Asia/Kolkata",
            "last_updated_epoch": 1704088800,  # 2024-01-01 06:00:00 UTC -> 11:30 IST
            "last_updated": "2024-01-01 11:30",
            "temperature_celsius": 28.0,
            "temperature_fahrenheit": 82.4,
            "humidity": 65,
            "wind_kph": 12.0,
            "wind_mph": 7.5,
            "pressure_mb": 1012.0,
            "pressure_in": 29.88,
            "precip_mm": 0.0,
            "uv_index": 6.0,
            "air_quality_PM2.5": 42.0,
            "air_quality_us-epa-index": 2,
        },
        {
            "country": "India",
            "location_name": "Vijayawada",
            "latitude": 16.51,
            "longitude": 80.65,
            "timezone": "Asia/Kolkata",
            "last_updated_epoch": 1704261600,  # 2024-01-03 06:00:00 UTC -> 11:30 IST (1-day gap)
            "last_updated": "2024-01-03 11:30",
            "temperature_celsius": 29.5,
            "temperature_fahrenheit": 85.1,
            "humidity": 60,
            "wind_kph": 10.0,
            "wind_mph": 6.2,
            "pressure_mb": 1013.0,
            "pressure_in": 29.91,
            "precip_mm": 0.2,
            "uv_index": 7.0,
            "air_quality_PM2.5": None,
            "air_quality_us-epa-index": 2,
        },
        {
            "country": "India",
            "location_name": "Vijayawada",
            "latitude": 16.51,
            "longitude": 80.65,
            "timezone": "Asia/Kolkata",
            "last_updated_epoch": 1704261600,  # exact duplicate
            "last_updated": "2024-01-03 11:30",
            "temperature_celsius": 29.5,
            "temperature_fahrenheit": 85.1,
            "humidity": 60,
            "wind_kph": 10.0,
            "wind_mph": 6.2,
            "pressure_mb": 1013.0,
            "pressure_in": 29.91,
            "precip_mm": 0.2,
            "uv_index": 7.0,
            "air_quality_PM2.5": None,
            "air_quality_us-epa-index": 2,
        },
    ]
    pd.DataFrame(rows).to_csv(path, index=False)


def test_profiler_rejects_missing_csv(tmp_path: Path) -> None:
    with pytest.raises(FileNotFoundError):
        profile_dataset(tmp_path / "missing.csv")


def test_profiler_computes_metrics_gaps_and_reports(tmp_path: Path) -> None:
    csv_path = tmp_path / "fixture.csv"
    json_out = tmp_path / "dataset_profile.json"
    md_out = tmp_path / "dataset_profiling_summary.md"
    _write_test_fixture_csv(csv_path)

    profile = generate_reports(csv_path, json_out, md_out)

    assert profile["file_metadata"]["row_count"] == 3
    assert profile["duplicates"]["exact_duplicate_rows"] == 1
    assert profile["duplicates"]["duplicate_country_location_epoch"] == 1
    assert profile["geography"]["unique_countries"] == 1
    assert profile["geography"]["unique_country_location_pairs"] == 1
    assert profile["timestamp_investigation"]["timezone_consistency"]["matched_within_1min"] == 3
    assert profile["per_city_temporal"]["gap_statistics"]["cities_with_at_least_one_gap"] == 1
    assert profile["time_series_feasibility"]["verdict"] == "INSUFFICIENT_TEMPORAL_DEPTH_FOR_TIME_SERIES"
    assert json_out.is_file()
    assert md_out.is_file()
    parsed = json.loads(
        json_out.read_text(encoding="utf-8"),
        parse_constant=lambda c: (_ for _ in ()).throw(ValueError(f"Non-standard JSON constant: {c}")),
    )
    assert parsed["file_metadata"]["sha256"] == profile["file_metadata"]["sha256"]
