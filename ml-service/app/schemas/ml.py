from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field


class MlForecastRequest(BaseModel):
    location: str | None = Field(default=None, min_length=1, max_length=120)
    latitude: float | None = Field(default=None, ge=-90.0, le=90.0)
    longitude: float | None = Field(default=None, ge=-180.0, le=180.0)
    target_variable: str = Field(default="temperature_celsius")
    horizon: str = Field(default="24h")
    use_live_sdk_origin: bool = Field(default=False)


class MlBatchForecastRequest(BaseModel):
    requests: list[MlForecastRequest] = Field(min_length=1, max_length=20)


class ObservationInput(BaseModel):
    city_id: str | None = None
    location_name: str | None = None
    timestamp_utc: str | None = None
    last_updated: str | None = None
    data_source: str = "api_input"
    temperature_celsius: float | None = None
    feels_like_celsius: float | None = None
    humidity: float | None = None
    wind_kph: float | None = None
    gust_kph: float | None = None
    pressure_mb: float | None = None
    precip_mm: float | None = None
    air_quality_Carbon_Monoxide: float | None = None
    air_quality_Sulphur_dioxide: float | None = None
    air_quality_PM2_5: float | None = Field(default=None, alias="air_quality_PM2.5")
    air_quality_PM10: float | None = None
    air_quality_Ozone: float | None = None

    model_config = {"populate_by_name": True}


class AnomalyDetectRequest(BaseModel):
    observations: list[ObservationInput] = Field(min_length=1, max_length=100)


class TrendsQuery(BaseModel):
    variable: str = "temperature_celsius"
    city: str | None = None
