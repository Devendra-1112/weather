"""Reusable Open-Meteo Python SDK client with 15-minute caching and retry handling.

Intended strictly for Python-side ML data preparation, feature engineering,
and scientific validation workflows; the Node.js backend remains the primary
public weather API gateway.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime, timezone
from pathlib import Path
from typing import Any, Sequence

import openmeteo_requests
import requests_cache
from retry_requests import retry

from app.config import settings


class OpenMeteoSDKError(RuntimeError):
    """Structured error raised when Open-Meteo SDK retrieval or validation fails."""

    def __init__(self, message: str, code: str = "OPEN_METEO_SDK_ERROR") -> None:
        super().__init__(message)
        self.code = code


@dataclass(frozen=True)
class WeatherResponseMetadata:
    latitude: float
    longitude: float
    elevation: float
    utc_offset_seconds: int
    source_url: str
    retrieved_at_utc: str
    cache_ttl_seconds: int
    used_cache_backend: str


def _validate_coordinates(latitude: float, longitude: float) -> None:
    if not (-90.0 <= latitude <= 90.0):
        raise ValueError(f"Latitude must be between -90 and 90, got {latitude}")
    if not (-180.0 <= longitude <= 180.0):
        raise ValueError(f"Longitude must be between -180 and 180, got {longitude}")


def _validate_date_range(start_date: str, end_date: str) -> None:
    try:
        start = date.fromisoformat(start_date)
        end = date.fromisoformat(end_date)
    except ValueError as exc:
        raise ValueError("start_date and end_date must use valid YYYY-MM-DD format") from exc

    if start < date(1940, 1, 1):
        raise ValueError("start_date cannot precede 1940-01-01")
    if start > end:
        raise ValueError("start_date must be on or before end_date")
    if (end - start).days + 1 > 366:
        raise ValueError("Date range cannot exceed 366 days per SDK call")


class OpenMeteoSDKClient:
    """Wrapper around openmeteo_requests.Client + requests_cache + retry_requests."""

    def __init__(
        self,
        cache_dir: Path | None = None,
        cache_ttl_seconds: int | None = None,
        retries: int = 5,
        backoff_factor: float = 0.2,
        client: Any | None = None,
        forecast_url: str | None = None,
        archive_url: str | None = None,
    ) -> None:
        self.cache_ttl_seconds = (
            cache_ttl_seconds if cache_ttl_seconds is not None else settings.weather_cache_ttl_seconds
        )
        self.forecast_url = forecast_url or settings.open_meteo_forecast_url
        self.archive_url = archive_url or settings.open_meteo_archive_url
        self._owns_session = client is None
        self._cache_session: requests_cache.CachedSession | None = None

        if client is not None:
            self._client = client
            self._cache_backend = "injected_client"
        else:
            target_dir = cache_dir or settings.open_meteo_cache_dir
            target_dir.mkdir(parents=True, exist_ok=True)
            cache_file = str(target_dir / "openmeteo_sdk_cache")
            self._cache_session = requests_cache.CachedSession(
                cache_name=cache_file,
                expire_after=self.cache_ttl_seconds,
            )
            retry_session = retry(
                self._cache_session,
                retries=retries,
                backoff_factor=backoff_factor,
            )
            self._client = openmeteo_requests.Client(session=retry_session)
            self._cache_backend = f"sqlite_requests_cache:{cache_file}"

    def __enter__(self) -> "OpenMeteoSDKClient":
        return self

    def __exit__(self, _exc_type: object, _exc_val: object, _exc_tb: object) -> None:
        self.close()

    def close(self) -> None:
        if self._cache_session is not None:
            self._cache_session.close()
            self._cache_session = None

    def fetch_forecast_raw(
        self,
        latitude: float,
        longitude: float,
        hourly_variables: Sequence[str] | None = None,
        daily_variables: Sequence[str] | None = None,
        forecast_days: int = 5,
        timezone_name: str = "auto",
    ) -> tuple[Any, WeatherResponseMetadata]:
        _validate_coordinates(latitude, longitude)
        hourly_list = list(hourly_variables or [])
        daily_list = list(daily_variables or [])
        if not hourly_list and not daily_list:
            raise ValueError("Provide at least one hourly or daily variable")

        params: dict[str, Any] = {
            "latitude": latitude,
            "longitude": longitude,
            "timezone": timezone_name,
            "forecast_days": forecast_days,
        }
        if hourly_list:
            params["hourly"] = ",".join(hourly_list)
        if daily_list:
            params["daily"] = ",".join(daily_list)

        return self._call_sdk(self.forecast_url, params)

    def fetch_historical_raw(
        self,
        latitude: float,
        longitude: float,
        start_date: str,
        end_date: str,
        hourly_variables: Sequence[str] | None = None,
        daily_variables: Sequence[str] | None = None,
        timezone_name: str = "auto",
    ) -> tuple[Any, WeatherResponseMetadata]:
        _validate_coordinates(latitude, longitude)
        _validate_date_range(start_date, end_date)
        hourly_list = list(hourly_variables or [])
        daily_list = list(daily_variables or [])
        if not hourly_list and not daily_list:
            raise ValueError("Provide at least one hourly or daily variable")

        params: dict[str, Any] = {
            "latitude": latitude,
            "longitude": longitude,
            "start_date": start_date,
            "end_date": end_date,
            "timezone": timezone_name,
        }
        if hourly_list:
            params["hourly"] = ",".join(hourly_list)
        if daily_list:
            params["daily"] = ",".join(daily_list)

        return self._call_sdk(self.archive_url, params)

    def _call_sdk(self, url: str, params: dict[str, Any]) -> tuple[Any, WeatherResponseMetadata]:
        try:
            responses = self._client.weather_api(url, params=params)
        except Exception as exc:
            raise OpenMeteoSDKError(
                f"Open-Meteo SDK request failed for {url}: {exc}",
                code="OPEN_METEO_UPSTREAM_FAILURE",
            ) from exc

        if not responses:
            raise OpenMeteoSDKError(
                f"Open-Meteo SDK returned empty response list for {url}",
                code="OPEN_METEO_EMPTY_RESPONSE",
            )

        response = responses[0]
        metadata = WeatherResponseMetadata(
            latitude=float(response.Latitude()),
            longitude=float(response.Longitude()),
            elevation=float(response.Elevation()),
            utc_offset_seconds=int(response.UtcOffsetSeconds()),
            source_url=url,
            retrieved_at_utc=datetime.now(timezone.utc).isoformat(),
            cache_ttl_seconds=self.cache_ttl_seconds,
            used_cache_backend=self._cache_backend,
        )
        return response, metadata
