from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field


class ChatHistoryMessage(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(min_length=1, max_length=4000)


class SelectedLocationContext(BaseModel):
    id: str | None = None
    name: str | None = None
    latitude: float | None = Field(default=None, ge=-90.0, le=90.0)
    longitude: float | None = Field(default=None, ge=-180.0, le=180.0)
    timezone: str | None = None


class AiChatRequest(BaseModel):
    message: str = Field(min_length=1, max_length=2000)
    conversation_history: list[ChatHistoryMessage] = Field(default_factory=list, max_length=20)
    selected_location: SelectedLocationContext | None = None


class ToolTrace(BaseModel):
    tool_name: str
    arguments: dict[str, Any] = Field(default_factory=dict)
    success: bool
    source: str
    retrieved_at: str | None = None
    observation_time: str | None = None
    cache_status: str | None = None
    is_stale: bool = False
    error: str | None = None


class SourceCitation(BaseModel):
    source: str
    category: Literal[
        "external_meteorological_forecast",
        "external_meteorological_observation",
        "historical_reanalysis",
        "air_quality_observation",
        "ml_statistical_prediction",
        "dataset_analytics",
        "geocoding_service",
    ]
    retrieved_at: str | None = None
    observation_time: str | None = None
    cache_status: str | None = None
    is_stale: bool = False


class ProviderExecutionInfo(BaseModel):
    configured_provider: str
    configured_model: str
    active_mode: str
    fallback_triggered: bool = False
    fallback_reason: str | None = None


class InformationClassifications(BaseModel):
    contains_external_weather_forecast: bool = False
    contains_external_live_observation: bool = False
    contains_historical_reanalysis: bool = False
    contains_ml_statistical_prediction: bool = False
    contains_ai_explanation: bool = True


class AiChatResponse(BaseModel):
    answer: str
    intent: str
    provider: ProviderExecutionInfo
    classifications: InformationClassifications
    tools_called: list[ToolTrace] = Field(default_factory=list)
    sources: list[SourceCitation] = Field(default_factory=list)
    freshness_summary: str
    resolved_location: dict[str, Any] | None = None
