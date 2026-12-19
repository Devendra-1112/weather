import json

import httpx
import pytest
from fastapi.testclient import TestClient

from app.ai.gemini_client import GeminiClient, GeminiClientError
from app.ai.orchestrator import WeatherAiOrchestrator
from app.ai.tools import WeatherToolExecutor
from app.config import Settings
from app.main import app
from app.schemas.ai import AiChatRequest, ChatHistoryMessage


def _mock_backend_transport() -> httpx.MockTransport:
    def handler(request: httpx.Request) -> httpx.Response:
        path = request.url.path
        if path.endswith("/locations/search"):
            q = request.url.params.get("q", "Vijayawada")
            coords = (17.385, 78.4867) if "hyderabad" in q.lower() else (
                (12.9716, 77.5946) if "bengaluru" in q.lower() else (16.5062, 80.648)
            )
            return httpx.Response(
                200,
                json={
                    "success": True,
                    "data": {
                        "query": q,
                        "count": 1,
                        "ambiguous": False,
                        "results": [
                            {
                                "name": q.title(),
                                "displayName": f"{q.title()}, India",
                                "latitude": coords[0],
                                "longitude": coords[1],
                                "timezone": "Asia/Kolkata",
                            }
                        ],
                        "freshness": {
                            "cacheStatus": "MISS",
                            "retrievedAt": "2026-12-06T19:00:00Z",
                            "source": "open-meteo-geocoding",
                        },
                    },
                },
            )
        if path.endswith("/weather/current"):
            loc = request.url.params.get("locationName", "Vijayawada")
            return httpx.Response(
                200,
                json={
                    "success": True,
                    "data": {
                        "location": {"name": loc, "latitude": 16.5062, "longitude": 80.648},
                        "current": {
                            "observedAt": "2026-12-07T00:30",
                            "temperatureC": 23.4,
                            "apparentTemperatureC": 25.8,
                            "relativeHumidityPct": 80,
                            "windSpeedKph": 5.2,
                            "precipitationMm": 0.0,
                            "uvIndex": 0.0,
                            "uvIndexMaxToday": 6.8,
                            "weatherDescription": "Partly cloudy",
                        },
                        "freshness": {
                            "cacheStatus": "HIT",
                            "isCached": True,
                            "isStale": False,
                            "retrievedAt": "2026-12-06T19:00:00Z",
                            "observationTime": "2026-12-07T00:30",
                            "source": "open-meteo-forecast",
                        },
                    },
                },
            )
        if path.endswith("/weather/forecast"):
            return httpx.Response(
                200,
                json={
                    "success": True,
                    "data": {
                        "location": {"name": "Vijayawada"},
                        "daily": [
                            {
                                "date": "2026-12-07",
                                "temperatureMinC": 21.0,
                                "temperatureMaxC": 30.5,
                                "precipitationSumMm": 0.0,
                                "precipitationProbabilityMaxPct": 10,
                                "windSpeedMaxKph": 12.0,
                                "uvIndexMax": 7.0,
                                "weatherDescription": "Mainly clear",
                            },
                            {
                                "date": "2026-12-08",
                                "temperatureMinC": 21.5,
                                "temperatureMaxC": 29.8,
                                "precipitationSumMm": 4.2,
                                "precipitationProbabilityMaxPct": 65,
                                "windSpeedMaxKph": 15.0,
                                "uvIndexMax": 6.5,
                                "weatherDescription": "Slight rain",
                            },
                        ],
                        "freshness": {
                            "cacheStatus": "MISS",
                            "isStale": False,
                            "retrievedAt": "2026-12-06T19:00:00Z",
                            "observationTime": "2026-12-07",
                            "source": "open-meteo-forecast",
                        },
                    },
                },
            )
        if path.endswith("/weather/air-quality"):
            return httpx.Response(
                200,
                json={
                    "success": True,
                    "data": {
                        "available": True,
                        "current": {
                            "observedAt": "2026-12-07T00:30",
                            "usAqi": 118,
                            "usAqiCategory": "Unhealthy for Sensitive Groups",
                            "europeanAqi": 48,
                            "europeanAqiCategory": "Moderate",
                            "pollutants": {
                                "pm2_5": 42.3,
                                "pm10": 51.0,
                                "ozone": 52.0,
                                "nitrogen_dioxide": 14.0,
                                "sulphur_dioxide": 6.0,
                                "carbon_monoxide": 280.0,
                            },
                        },
                        "freshness": {
                            "cacheStatus": "MISS",
                            "isStale": False,
                            "retrievedAt": "2026-12-06T19:00:00Z",
                            "observationTime": "2026-12-07T00:30",
                            "source": "open-meteo-air-quality",
                        },
                    },
                },
            )
        if path.endswith("/weather/records"):
            return httpx.Response(
                200,
                json={
                    "success": True,
                    "data": {"items": [], "pagination": {"total": 0}},
                },
            )
        return httpx.Response(404, json={"success": False, "error": {"message": "Not found"}})

    return httpx.MockTransport(handler)


@pytest.mark.asyncio
async def test_gemini_function_calling_loop_with_mocked_gemini_and_backend() -> None:
    call_counter = {"n": 0}

    def gemini_handler(request: httpx.Request) -> httpx.Response:
        # Ensure API key travels in header, never query string
        assert "key=" not in str(request.url)
        assert request.headers.get("x-goog-api-key") == "test-gemini-key-123"
        call_counter["n"] += 1

        if call_counter["n"] == 1:
            return httpx.Response(
                200,
                json={
                    "candidates": [
                        {
                            "content": {
                                "role": "model",
                                "parts": [
                                    {
                                        "functionCall": {
                                            "name": "search_locations",
                                            "args": {"query": "Vijayawada"},
                                        }
                                    }
                                ],
                            },
                            "finishReason": "STOP",
                        }
                    ]
                },
            )
        if call_counter["n"] == 2:
            return httpx.Response(
                200,
                json={
                    "candidates": [
                        {
                            "content": {
                                "role": "model",
                                "parts": [
                                    {
                                        "functionCall": {
                                            "name": "get_five_day_forecast",
                                            "args": {
                                                "latitude": 16.5062,
                                                "longitude": 80.648,
                                                "location_name": "Vijayawada",
                                            },
                                        }
                                    }
                                ],
                            },
                            "finishReason": "STOP",
                        }
                    ]
                },
            )
        body = json.loads(request.content.decode("utf-8"))
        # Verify functionResponse was fed back to Gemini
        last_parts = body["contents"][-1]["parts"]
        assert last_parts[0]["functionResponse"]["name"] == "get_five_day_forecast"
        return httpx.Response(
            200,
            json={
                "candidates": [
                    {
                        "content": {
                            "role": "model",
                            "parts": [
                                {
                                    "text": (
                                        "External Open-Meteo Forecast for Vijayawada: "
                                        "2026-12-08 expects slight rain (65% probability, 4.2 mm). "
                                        "Source: open-meteo-forecast (retrieved 2026-12-06T19:00:00Z)."
                                    )
                                }
                            ],
                        },
                        "finishReason": "STOP",
                    }
                ]
            },
        )

    cfg = Settings(
        llm_provider="gemini",
        gemini_api_key="test-gemini-key-123",
        gemini_model="gemini-2.5-flash",
    )
    gemini = GeminiClient(app_settings=cfg, transport=httpx.MockTransport(gemini_handler))
    tools = WeatherToolExecutor(app_settings=cfg, backend_transport=_mock_backend_transport())
    orchestrator = WeatherAiOrchestrator(app_settings=cfg, gemini_client=gemini, tool_executor=tools)

    res = await orchestrator.chat(AiChatRequest(message="Will it rain in Vijayawada tomorrow?"))
    assert res.provider.active_mode == "gemini_api"
    assert res.provider.fallback_triggered is False
    assert [t.tool_name for t in res.tools_called] == ["search_locations", "get_five_day_forecast"]
    assert res.classifications.contains_external_weather_forecast is True
    assert "65%" in res.answer


@pytest.mark.asyncio
async def test_gemini_invalid_key_and_rate_limit_fall_back_safely_without_leaking_key() -> None:
    secret_key = "SUPER_SECRET_INVALID_KEY_999"

    def bad_key_handler(_request: httpx.Request) -> httpx.Response:
        return httpx.Response(401, json={"error": {"message": "API key not valid"}})

    cfg = Settings(
        llm_provider="gemini",
        gemini_api_key=secret_key,
        gemini_model="gemini-2.5-flash",
        llm_allow_deterministic_fallback=True,
    )
    gemini = GeminiClient(app_settings=cfg, transport=httpx.MockTransport(bad_key_handler))
    tools = WeatherToolExecutor(app_settings=cfg, backend_transport=_mock_backend_transport())
    orchestrator = WeatherAiOrchestrator(app_settings=cfg, gemini_client=gemini, tool_executor=tools)

    res = await orchestrator.chat(AiChatRequest(message="Explain the current air quality in Vijayawada"))
    assert res.provider.fallback_triggered is True
    assert res.provider.active_mode == "deterministic_fallback"
    assert "GEMINI_INVALID_KEY" in (res.provider.fallback_reason or "")
    assert secret_key not in res.answer
    assert secret_key not in (res.provider.fallback_reason or "")
    assert "118" in res.answer
    assert "42.3" in res.answer


@pytest.mark.asyncio
async def test_deterministic_missing_key_handles_comparisons_ml_status_and_followups(tmp_path) -> None:
    empty_models = tmp_path / "empty_models"
    empty_models.mkdir()
    cfg = Settings(
        llm_provider="gemini",
        gemini_api_key="",
        llm_allow_deterministic_fallback=True,
        models_dir=empty_models,
    )
    tools = WeatherToolExecutor(app_settings=cfg, backend_transport=_mock_backend_transport())
    orchestrator = WeatherAiOrchestrator(app_settings=cfg, tool_executor=tools)

    # 1. Comparison query
    cmp_res = await orchestrator.chat(
        AiChatRequest(message="Compare the weather in Vijayawada and Bengaluru")
    )
    assert cmp_res.intent == "LOCATION_COMPARISON"
    assert cmp_res.tools_called[0].tool_name == "compare_weather_between_locations"
    assert "23.4°C" in cmp_res.answer

    # 2. ML forecast status does not invent predictions when models are absent
    ml_res = await orchestrator.chat(AiChatRequest(message="What does the ClimateCast ML model predict?"))
    assert ml_res.intent == "ML_FORECAST_EXPLANATION"
    assert "not been trained yet" in ml_res.answer
    assert ml_res.classifications.contains_ml_statistical_prediction is True

    # 3. Context-aware follow-up picks up city from conversation_history
    followup_res = await orchestrator.chat(
        AiChatRequest(
            message="Explain the current air quality there",
            conversation_history=[
                ChatHistoryMessage(role="user", content="What is the weather in Hyderabad?"),
                ChatHistoryMessage(role="assistant", content="Current weather for **Hyderabad, India**: 23.4°C."),
            ],
        )
    )
    assert followup_res.intent == "AIR_QUALITY_EXPLANATION"
    assert followup_res.resolved_location is not None
    assert "Hyderabad" in str(followup_res.resolved_location.get("displayName", ""))


@pytest.mark.asyncio
async def test_ai_ml_tools_handle_trained_models_anomalies_and_trends(tmp_path) -> None:
    from pathlib import Path
    from tests.test_ml_pipeline import _build_synthetic_clean_csv
    from app.ml.trainer import train_all_models

    cleaned_csv = tmp_path / "cleaned.csv"
    models_dir = tmp_path / "models"
    _build_synthetic_clean_csv(cleaned_csv, n_days=80)
    train_all_models(
        cleaned_csv=cleaned_csv,
        cleaning_manifest_path=tmp_path / "none.json",
        models_dir=models_dir,
        targets=("temperature_celsius",),
    )

    cfg = Settings(
        llm_provider="gemini",
        gemini_api_key="",
        llm_allow_deterministic_fallback=True,
        models_dir=models_dir,
    )
    tools = WeatherToolExecutor(app_settings=cfg, backend_transport=_mock_backend_transport())

    # Test get_ml_evaluation_metrics
    m_payload, _, _ = await tools.execute_tool("get_ml_evaluation_metrics", {})
    assert m_payload["available"] is True
    assert "temperature_celsius" in m_payload["metrics_by_target"]

    # Test get_verified_ml_forecasts (specification ready)
    f_payload, _, _ = await tools.execute_tool("get_verified_ml_forecasts", {})
    assert f_payload["available"] is True
    assert f_payload["status"] == "ready_specify_location"

    # Test explain_weather_anomaly tool
    a_payload, _, _ = await tools.execute_tool("explain_weather_anomaly", {"category": "all"})
    assert "counts_by_category" in a_payload or a_payload.get("available") is False


@pytest.mark.asyncio
async def test_gemini_client_timeout_and_model_unavailable_errors() -> None:
    def timeout_handler(_request: httpx.Request) -> httpx.Response:
        raise httpx.ReadTimeout("Timed out")

    cfg = Settings(llm_provider="gemini", gemini_api_key="test-key", gemini_model="gemini-missing")
    t_client = GeminiClient(app_settings=cfg, transport=httpx.MockTransport(timeout_handler))
    with pytest.raises(GeminiClientError) as exc_info:
        await t_client.generate_content(
            contents=[{"role": "user", "parts": [{"text": "Hi"}]}],
            system_instruction="test",
            function_declarations=[],
        )
    assert exc_info.value.code == "GEMINI_TIMEOUT"

    def not_found_handler(_request: httpx.Request) -> httpx.Response:
        return httpx.Response(404, json={"error": {"message": "Model not found"}})

    nf_client = GeminiClient(app_settings=cfg, transport=httpx.MockTransport(not_found_handler))
    with pytest.raises(GeminiClientError) as nf_err:
        await nf_client.verify_model_available()
    assert nf_err.value.code == "GEMINI_MODEL_UNAVAILABLE"


def test_internal_ai_status_endpoint_reports_gemini_config() -> None:
    client = TestClient(app)
    resp = client.get("/internal/ai/status")
    assert resp.status_code == 200
    body = resp.json()
    assert body["configured_provider"] == "gemini"
    assert body["configured_model"] == "gemini-2.5-flash"
