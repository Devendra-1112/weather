from pathlib import Path

import numpy as np
import pandas as pd
import pytest

from app.weather_sdk.client import OpenMeteoSDKClient, OpenMeteoSDKError
from app.weather_sdk.processors import (
    extract_daily_dataframe,
    extract_hourly_dataframe,
    fetch_prepared_forecast_dataframes,
    fetch_prepared_historical_dataframes,
    validate_and_preprocess_weather_df,
)


class _FakeVariable:
    def __init__(self, values: list[float]) -> None:
        self._values = np.array(values, dtype=np.float32)

    def ValuesAsNumpy(self) -> np.ndarray:
        return self._values


class _FakeBlock:
    def __init__(self, start: int, end: int, interval: int, columns: list[list[float]]) -> None:
        self._start = start
        self._end = end
        self._interval = interval
        self._columns = [_FakeVariable(col) for col in columns]

    def Time(self) -> int:
        return self._start

    def TimeEnd(self) -> int:
        return self._end

    def Interval(self) -> int:
        return self._interval

    def Variables(self, idx: int) -> _FakeVariable:
        return self._columns[idx]


class _FakeResponse:
    def __init__(self, hourly: _FakeBlock | None, daily: _FakeBlock | None) -> None:
        self._hourly = hourly
        self._daily = daily

    def Latitude(self) -> float:
        return 16.5062

    def Longitude(self) -> float:
        return 80.6480

    def Elevation(self) -> float:
        return 49.0

    def UtcOffsetSeconds(self) -> int:
        return 19800

    def Hourly(self) -> _FakeBlock | None:
        return self._hourly

    def Daily(self) -> _FakeBlock | None:
        return self._daily


class _FakeSDKClient:
    def __init__(self, responses: list[_FakeResponse] | None = None, fail: bool = False) -> None:
        self._responses = responses or []
        self._fail = fail
        self.calls: list[tuple[str, dict]] = []

    def weather_api(self, url: str, params: dict):
        self.calls.append((url, params))
        if self._fail:
            raise RuntimeError("Network timeout simulated")
        return self._responses


def test_sdk_client_validates_inputs_and_initializes_15min_cache(tmp_path: Path) -> None:
    with OpenMeteoSDKClient(cache_dir=tmp_path, cache_ttl_seconds=900) as sdk:
        assert sdk.cache_ttl_seconds == 900
        with pytest.raises(ValueError):
            sdk.fetch_forecast_raw(latitude=95.0, longitude=80.0, hourly_variables=["temperature_2m"])
        with pytest.raises(ValueError):
            sdk.fetch_historical_raw(
                latitude=16.5,
                longitude=80.6,
                start_date="2025-05-10",
                end_date="2025-05-01",
                daily_variables=["temperature_2m_max"],
            )


def test_sdk_error_handling_and_dataframe_conversion() -> None:
    failing_sdk = OpenMeteoSDKClient(client=_FakeSDKClient(fail=True))
    with pytest.raises(OpenMeteoSDKError):
        failing_sdk.fetch_forecast_raw(16.5, 80.6, hourly_variables=["temperature_2m"])

    # 3 hourly timestamps starting 2026-12-06T00:00Z (1796515200)
    t0 = 1796515200
    hourly_block = _FakeBlock(
        start=t0,
        end=t0 + 3 * 3600,
        interval=3600,
        columns=[[26.5, 27.0, 28.2], [72.0, 70.0, 68.0]],
    )
    daily_block = _FakeBlock(
        start=t0,
        end=t0 + 2 * 86400,
        interval=86400,
        columns=[[31.5, 32.0], [21.0, 21.5]],
    )
    fake_sdk = OpenMeteoSDKClient(client=_FakeSDKClient(responses=[_FakeResponse(hourly_block, daily_block)]))

    prepared = fetch_prepared_forecast_dataframes(
        fake_sdk,
        latitude=16.5062,
        longitude=80.6480,
        hourly_variables=["temperature_2m", "relative_humidity_2m"],
        daily_variables=["temperature_2m_max", "temperature_2m_min"],
    )
    assert prepared["metadata"].elevation == 49.0
    assert len(prepared["hourly_df"]) == 3
    assert len(prepared["daily_df"]) == 2
    assert prepared["hourly_validation"].is_valid is True
    assert prepared["daily_validation"].is_valid is True

    hist_prepared = fetch_prepared_historical_dataframes(
        fake_sdk,
        latitude=16.5062,
        longitude=80.6480,
        start_date="2026-12-01",
        end_date="2026-12-02",
        hourly_variables=["temperature_2m", "relative_humidity_2m"],
        daily_variables=["temperature_2m_max", "temperature_2m_min"],
    )
    assert len(hist_prepared["daily_df"]) == 2


def test_dataframe_validation_deduplicates_and_flags_physical_anomalies() -> None:
    df = pd.DataFrame(
        {
            "timestamp_utc": [
                "2026-12-06T02:00:00Z",
                "2026-12-06T00:00:00Z",
                "2026-12-06T00:00:00Z",
            ],
            "temperature_2m": [np.inf, 25.0, 25.0],
            "relative_humidity_2m": [115.0, 65.0, 65.0],
        }
    )
    clean_df, report = validate_and_preprocess_weather_df(
        df, "timestamp_utc", ["temperature_2m", "relative_humidity_2m"]
    )
    assert report.duplicate_timestamps_removed == 1
    assert report.non_finite_replaced_count == 1
    assert report.is_valid is False
    assert any("relative_humidity_2m" in w for w in report.domain_warnings)
    assert pd.isna(clean_df.iloc[1]["temperature_2m"])
    assert clean_df["timestamp_utc"].is_monotonic_increasing


def test_extract_functions_raise_on_missing_blocks() -> None:
    empty_resp = _FakeResponse(None, None)
    with pytest.raises(ValueError):
        extract_hourly_dataframe(empty_resp, ["temperature_2m"])
    with pytest.raises(ValueError):
        extract_daily_dataframe(empty_resp, ["temperature_2m_max"])
