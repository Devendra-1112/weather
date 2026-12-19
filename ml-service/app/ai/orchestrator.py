"""AI Weather Assistant Orchestrator with Gemini function calling and deterministic fallback."""

from __future__ import annotations

import asyncio
import re
from datetime import date, datetime, timedelta, timezone
from typing import Any

from app.ai.gemini_client import GeminiClient, GeminiClientError
from app.ai.llm_provider import create_llm_provider
from app.ai.tools import GEMINI_FUNCTION_DECLARATIONS, WeatherToolExecutor
from app.config import Settings, settings
from app.schemas.ai import (
    AiChatRequest,
    AiChatResponse,
    InformationClassifications,
    ProviderExecutionInfo,
    SourceCitation,
    ToolTrace,
)

_COMPARE_RE = re.compile(
    r"\bcompare\b.*?\b(?:between|in|for|of)?\s*([A-Za-z][A-Za-z\s'-]{1,40}?)\s+(?:and|vs\.?|versus|with)\s+([A-Za-z][A-Za-z\s'-]{1,40})(?:\?|$|\.)",
    re.IGNORECASE,
)
_CITY_PREP_RE = re.compile(
    r"\b(?:in|at|for|to|of|around|about)\s+([A-Za-z][A-Za-z\s'-]{1,40}?)(?=\s+(?:today|tomorrow|tonight|now|currently|this|next|last|yesterday|forecast|weather|aqi|air|rain|temperature|\d{4}-\d{2}-\d{2})|[?.!,]|$)",
    re.IGNORECASE,
)
_ISO_DATE_RE = re.compile(r"\b(\d{4}-\d{2}-\d{2})\b")
_STOP_LOCATION_WORDS = {
    "there",
    "here",
    "it",
    "its",
    "this",
    "that",
    "the",
    "today",
    "tomorrow",
    "now",
    "currently",
    "weather",
    "air quality",
    "current air quality",
    "forecast",
    "ml",
    "history",
    "historical",
}


def detect_intent(message: str) -> str:
    lowered = message.lower()
    if "compare" in lowered or " versus " in lowered or " vs " in lowered:
        return "LOCATION_COMPARISON"
    if any(k in lowered for k in ("ml model", "machine learning", "statistical model", "kaggle model")):
        return "ML_FORECAST_EXPLANATION"
    if any(k in lowered for k in ("unusual", "anomal", "pattern", "stored record", "analytics", "dataset")):
        return "WEATHER_ANALYTICS_SUMMARY"
    if _ISO_DATE_RE.search(lowered) or any(
        k in lowered for k in ("historical", "history", "last week", "yesterday", "past ")
    ):
        return "HISTORICAL_WEATHER_ANALYSIS"
    if any(k in lowered for k in ("air quality", "aqi", "pm2.5", "pm10", "pollution", "ozone")):
        return "AIR_QUALITY_EXPLANATION"
    if any(k in lowered for k in ("travel", "safe to", "risk", "advisory", "outdoor", "commute")):
        return "WEATHER_RISK_AND_TRAVEL_SUMMARY"
    if any(k in lowered for k in ("tomorrow", "5-day", "five-day", "five day", "will it rain", "forecast", "week")):
        return "FIVE_DAY_FORECAST_EXPLANATION"
    if any(k in lowered for k in ("weather", "temperature", "hot", "cold", "humid", "wind", "rain", "uv")):
        return "CURRENT_WEATHER_EXPLANATION"
    return "GENERAL_WEATHER_INQUIRY"


def _extract_location_from_text(text: str) -> str | None:
    for match in _CITY_PREP_RE.finditer(text):
        candidate = match.group(1).strip(" .,?!")
        if candidate.lower() not in _STOP_LOCATION_WORDS and len(candidate) >= 2:
            return candidate
    return None


def _resolve_context_location(request: AiChatRequest) -> tuple[str | None, dict[str, Any] | None]:
    explicit = _extract_location_from_text(request.message)
    if explicit:
        if (
            request.selected_location
            and request.selected_location.name
            and explicit.lower() == request.selected_location.name.lower()
            and request.selected_location.latitude is not None
            and request.selected_location.longitude is not None
        ):
            return explicit, request.selected_location.model_dump()
        return explicit, None

    if request.selected_location and (
        request.selected_location.name
        or (request.selected_location.latitude is not None and request.selected_location.longitude is not None)
    ):
        return request.selected_location.name, request.selected_location.model_dump()

    # Follow-up resolution from prior conversation turns
    for prev in reversed(request.conversation_history):
        found = _extract_location_from_text(prev.content)
        if found:
            return found, None
        # Also detect "Weather for <City>" or "**<City>**" in previous assistant responses
        bold_match = re.search(r"\*\*([A-Z][A-Za-z\s'-]{1,40}?)(?:,|\*\*)", prev.content)
        if bold_match:
            cand = bold_match.group(1).strip()
            if cand.lower() not in _STOP_LOCATION_WORDS:
                return cand, None

    return None, None


def _build_classifications(sources: list[SourceCitation]) -> InformationClassifications:
    categories = {s.category for s in sources}
    return InformationClassifications(
        contains_external_weather_forecast="external_meteorological_forecast" in categories,
        contains_external_live_observation=(
            "external_meteorological_observation" in categories
            or "air_quality_observation" in categories
        ),
        contains_historical_reanalysis="historical_reanalysis" in categories,
        contains_ml_statistical_prediction="ml_statistical_prediction" in categories,
        contains_ai_explanation=True,
    )


def _summarize_freshness(sources: list[SourceCitation], fallback_triggered: bool) -> str:
    if not sources:
        return "No external weather or database tools were executed for this turn."
    parts: list[str] = []
    seen: set[str] = set()
    for s in sources:
        key = f"{s.source}:{s.cache_status}"
        if key in seen:
            continue
        seen.add(key)
        status = s.cache_status or "LIVE"
        stale_flag = " [STALE FALLBACK]" if s.is_stale else ""
        ts = s.retrieved_at or "unknown time"
        parts.append(f"{s.source} ({status}{stale_flag}, retrieved {ts})")
    summary = "Sources: " + "; ".join(parts)
    if fallback_triggered:
        summary += " | Synthesized via deterministic fallback orchestrator."
    return summary


class WeatherAiOrchestrator:
    """Orchestrates Gemini tool calling with deterministic grounded fallback."""

    def __init__(
        self,
        app_settings: Settings = settings,
        gemini_client: GeminiClient | None = None,
        tool_executor: WeatherToolExecutor | None = None,
    ) -> None:
        self._settings = app_settings
        self._gemini = gemini_client or GeminiClient(app_settings=app_settings)
        self._tools = tool_executor or WeatherToolExecutor(app_settings=app_settings)

    def _build_system_instruction(self, request: AiChatRequest) -> str:
        today = datetime.now(timezone.utc).date().isoformat()
        loc_hint = ""
        if request.selected_location and request.selected_location.name:
            sl = request.selected_location
            loc_hint = (
                f"\nActive selected location context: {sl.name} "
                f"(lat={sl.latitude}, lon={sl.longitude}, tz={sl.timezone})."
            )

        return (
            "You are ClimateCast AI, a strictly grounded meteorological and air-quality assistant.\n"
            f"Current UTC date: {today}.{loc_hint}\n\n"
            "STRICT ENGINEERING RULES:\n"
            "1. Never invent temperatures, rain probabilities, wind speeds, AQI values, or ML predictions.\n"
            "2. Always call the provided backend tools before answering weather, location, AQI, historical, or ML questions.\n"
            "3. If search_locations returns ambiguous=true with distinct countries/regions, explicitly mention the ambiguity and which candidate was inspected.\n"
            "4. Clearly separate and label: (a) External Meteorological Forecasts/Observations (Open-Meteo), "
            "(b) Historical Reanalysis (Open-Meteo ERA5 Archive), (c) ClimateCast ML Statistical Predictions (if trained), and (d) AI-Generated Explanations.\n"
            "5. Always disclose data sources, retrieval timestamps, cache status, and uncertainty or data lag when applicable."
        )

    async def chat(self, request: AiChatRequest) -> AiChatResponse:
        provider_status = create_llm_provider(self._settings).status()
        intent = detect_intent(request.message)

        should_try_gemini = (
            self._settings.llm_provider == "gemini"
            and self._gemini.is_configured()
            and provider_status.active_mode == "gemini_api"
        )

        if should_try_gemini:
            try:
                return await self._run_gemini_loop(request, intent, provider_status)
            except GeminiClientError as exc:
                if not self._settings.llm_allow_deterministic_fallback:
                    raise
                return await self._run_deterministic(
                    request=request,
                    intent=intent,
                    configured_provider=provider_status.configured_provider,
                    configured_model=provider_status.configured_model,
                    fallback_triggered=True,
                    fallback_reason=f"{exc.code}: {exc}",
                )

        fallback_reason = (
            "GEMINI_API_KEY not configured; using grounded deterministic orchestrator."
            if self._settings.llm_provider == "gemini"
            else f"Configured provider mode '{provider_status.active_mode}'."
        )
        return await self._run_deterministic(
            request=request,
            intent=intent,
            configured_provider=provider_status.configured_provider,
            configured_model=provider_status.configured_model,
            fallback_triggered=self._settings.llm_provider != "deterministic",
            fallback_reason=fallback_reason,
        )

    async def _run_gemini_loop(
        self,
        request: AiChatRequest,
        intent: str,
        provider_status: Any,
    ) -> AiChatResponse:
        contents: list[dict[str, Any]] = []
        for msg in request.conversation_history[-10:]:
            role = "model" if msg.role == "assistant" else "user"
            contents.append({"role": role, "parts": [{"text": msg.content}]})
        contents.append({"role": "user", "parts": [{"text": request.message}]})

        system_instruction = self._build_system_instruction(request)
        tools_called: list[ToolTrace] = []
        sources: list[SourceCitation] = []
        resolved_location: dict[str, Any] | None = (
            request.selected_location.model_dump() if request.selected_location else None
        )

        final_text: str | None = None
        for _round in range(4):
            turn = await self._gemini.generate_content(
                contents=contents,
                system_instruction=system_instruction,
                function_declarations=GEMINI_FUNCTION_DECLARATIONS,
            )

            if not turn.function_calls:
                final_text = turn.text
                break

            contents.append(turn.raw_model_content)
            response_parts: list[dict[str, Any]] = []

            executed = await asyncio.gather(
                *(self._tools.execute_tool(call.name, call.args) for call in turn.function_calls)
            )

            for call, (payload, trace, cites) in zip(turn.function_calls, executed):
                tools_called.append(trace)
                sources.extend(cites)

                if call.name == "search_locations" and trace.success:
                    results = payload.get("results") or []
                    if results:
                        resolved_location = results[0]
                elif "location" in payload and isinstance(payload["location"], dict):
                    resolved_location = payload["location"]

                response_parts.append(
                    {
                        "functionResponse": {
                            "name": call.name,
                            "response": payload,
                        }
                    }
                )

            contents.append({"role": "user", "parts": response_parts})

        # Guard against Gemini answering a weather intent without calling any tool
        if not tools_called and intent != "GENERAL_WEATHER_INQUIRY":
            return await self._run_deterministic(
                request=request,
                intent=intent,
                configured_provider=provider_status.configured_provider,
                configured_model=provider_status.configured_model,
                fallback_triggered=True,
                fallback_reason="LLM skipped tool execution; enforced deterministic tool-grounded response.",
            )

        if not final_text:
            raise GeminiClientError(
                "Gemini finished tool loop without final response text.",
                code="GEMINI_EMPTY_RESPONSE",
                status_code=502,
            )

        return AiChatResponse(
            answer=final_text,
            intent=intent,
            provider=ProviderExecutionInfo(
                configured_provider=provider_status.configured_provider,
                configured_model=provider_status.configured_model,
                active_mode="gemini_api",
                fallback_triggered=False,
                fallback_reason=None,
            ),
            classifications=_build_classifications(sources),
            tools_called=tools_called,
            sources=sources,
            freshness_summary=_summarize_freshness(sources, fallback_triggered=False),
            resolved_location=resolved_location,
        )

    async def _run_deterministic(
        self,
        request: AiChatRequest,
        intent: str,
        configured_provider: str,
        configured_model: str,
        fallback_triggered: bool,
        fallback_reason: str | None,
    ) -> AiChatResponse:
        tools_called: list[ToolTrace] = []
        sources: list[SourceCitation] = []
        resolved_location: dict[str, Any] | None = None

        async def call_tool(name: str, args: dict[str, Any]) -> dict[str, Any]:
            payload, trace, cites = await self._tools.execute_tool(name, args)
            tools_called.append(trace)
            sources.extend(cites)
            return payload

        # 1. Location comparison
        if intent == "LOCATION_COMPARISON":
            cmp_match = _COMPARE_RE.search(request.message)
            if cmp_match:
                cities = [cmp_match.group(1).strip(), cmp_match.group(2).strip()]
                payload = await call_tool("compare_weather_between_locations", {"locations": cities})
                lines = ["### Weather Comparison (External Meteorological Data & Air Quality)\n"]
                for entry in payload.get("comparisons", []):
                    if not entry.get("found"):
                        lines.append(f"- **{entry['query']}**: Location not found via geocoding.")
                        continue
                    sel = entry["selected_candidate"]
                    cur = (entry.get("current") or {}).get("current") or {}
                    aqi = (entry.get("air_quality") or {}).get("current") or {}
                    ambig_note = (
                        f" *(selected top of {entry['ambiguous_candidates_count']} candidates)*"
                        if entry.get("ambiguous_candidates_count", 1) > 1
                        else ""
                    )
                    lines.append(
                        f"- **{sel['displayName']}**{ambig_note}: "
                        f"Temp `{cur.get('temperatureC')}°C` (feels like `{cur.get('apparentTemperatureC')}°C`), "
                        f"Humidity `{cur.get('relativeHumidityPct')}%`, Wind `{cur.get('windSpeedKph')} km/h`, "
                        f"Condition `{cur.get('weatherDescription')}`, "
                        f"US AQI `{aqi.get('usAqi', 'N/A')}` ({aqi.get('usAqiCategory', 'Unavailable')})."
                    )
                lines.append("\n*Classification: External meteorological observations & air-quality telemetry (Open-Meteo / CAMS).*")
                answer = "\n".join(lines)
                return AiChatResponse(
                    answer=answer,
                    intent=intent,
                    provider=ProviderExecutionInfo(
                        configured_provider=configured_provider,
                        configured_model=configured_model,
                        active_mode="deterministic_fallback",
                        fallback_triggered=fallback_triggered,
                        fallback_reason=fallback_reason,
                    ),
                    classifications=_build_classifications(sources),
                    tools_called=tools_called,
                    sources=sources,
                    freshness_summary=_summarize_freshness(sources, fallback_triggered),
                    resolved_location=resolved_location,
                )

        # 2. ML forecast & evaluation explanation
        if intent == "ML_FORECAST_EXPLANATION":
            loc_name, loc_ctx = _resolve_context_location(request)
            ml_args: dict[str, Any] = {}
            if loc_name:
                ml_args["location_name"] = loc_name
            if loc_ctx and loc_ctx.get("latitude") is not None and loc_ctx.get("longitude") is not None:
                ml_args["latitude"] = loc_ctx["latitude"]
                ml_args["longitude"] = loc_ctx["longitude"]

            ml_payload = await call_tool("get_verified_ml_forecasts", ml_args)
            metrics_payload = await call_tool("get_ml_evaluation_metrics", {})

            if not ml_payload.get("available"):
                answer = (
                    "**ClimateCast ML Statistical Forecast Status:**\n"
                    f"{ml_payload.get('message')}\n\n"
                    "*Note: If you need official 5-day weather forecasts right now, ask for a city forecast (sourced separately from Open-Meteo meteorological models).*"
                )
            elif ml_payload.get("status") == "ready_specify_location":
                temp_info = (metrics_payload.get("metrics_by_target") or {}).get("temperature_celsius", {})
                sel_m = temp_info.get("selected_model", "N/A")
                sel_test = (temp_info.get("benchmarks") or {}).get(sel_m, {}).get("test", {})
                answer = (
                    "**ClimateCast ML Statistical Model Registry (Trained & Verified):**\n"
                    f"- **Model Version:** `{ml_payload.get('model_version')}` | **Eligible Cities:** `{ml_payload.get('eligible_cities_count')}` | **Supported Horizon:** `24h`\n"
                    f"- **Primary Target (`temperature_celsius`, `{sel_m}`):** Test `MAE={sel_test.get('mae')}`, `RMSE={sel_test.get('rmse')}`, `R2={sel_test.get('r2')}`\n"
                    "- Specify an eligible city (for example: *\"What does the ClimateCast ML model predict for New Delhi?\"*) to generate a grounded 24h statistical forecast.\n\n"
                    "*Classification: ClimateCast ML statistical predictions & evaluation metrics (distinct from Open-Meteo NWP meteorological forecasts).*"
                )
            else:
                pred = ml_payload.get("prediction", {})
                ci = ml_payload.get("confidence_interval_90pct", {})
                ev = ml_payload.get("evaluation_metrics", {}).get("selected_model_test", {})
                answer = (
                    f"**ClimateCast ML Statistical Prediction (`24h` | {ml_payload.get('location', {}).get('city_id')}):**\n"
                    f"- **Predicted {ml_payload.get('target_variable')}:** `{pred.get('value')} {pred.get('unit')}` "
                    f"(90% residual interval: `{ci.get('lower')}..{ci.get('upper')} {pred.get('unit')}`)\n"
                    f"- **Model:** `{ml_payload.get('model_name')}` (`{ml_payload.get('model_version')}`) | "
                    f"Test `MAE={ev.get('mae')}`, `RMSE={ev.get('rmse')}`, `R2={ev.get('r2')}`\n"
                    f"- **Origin Value:** `{pred.get('origin_observed_value')} {pred.get('unit')}`\n\n"
                    "*Classification: ClimateCast ML statistical model output trained on Kaggle Global Weather Repository (NOT an Open-Meteo meteorological forecast).*"
                )
            return AiChatResponse(
                answer=answer,
                intent=intent,
                provider=ProviderExecutionInfo(
                    configured_provider=configured_provider,
                    configured_model=configured_model,
                    active_mode="deterministic_fallback",
                    fallback_triggered=fallback_triggered,
                    fallback_reason=fallback_reason,
                ),
                classifications=_build_classifications(sources),
                tools_called=tools_called,
                sources=sources,
                freshness_summary=_summarize_freshness(sources, fallback_triggered),
                resolved_location=resolved_location,
            )

        # 3. Dataset / stored weather analytics & anomalies
        if intent == "WEATHER_ANALYTICS_SUMMARY":
            analytics = await call_tool("get_weather_analytics", {})
            anom = await call_tool("explain_weather_anomaly", {})
            prof = analytics.get("global_dataset_profile") or {}
            viol = prof.get("domain_sanity_violations") or {}
            stored = analytics.get("stored_records_count", 0)
            answer_lines = [
                "### Weather Analytics & Anomaly Findings",
                f"- **Persisted Database Weather Records:** `{stored}`",
            ]
            if prof:
                answer_lines.extend(
                    [
                        f"- **Global Weather Repository Rows Audited:** `{prof.get('row_count')}` across `{prof.get('unique_country_location_pairs')}` city-country pairs.",
                        f"- **Sensor/Sentinel Anomalies Detected:** `extreme_pressure_mb_outside_850_1090={viol.get('extreme_pressure_mb_outside_850_1090', 0)}`, "
                        f"`extreme_wind_kph_over_450={viol.get('extreme_wind_kph_over_450', 0)}`, "
                        f"`extreme_temperature_c_outside_m90_60={viol.get('extreme_temperature_c_outside_m90_60', 0)}`, "
                        f"`negative_co={viol.get('negative_co', 0)}`, `negative_so2={viol.get('negative_so2', 0)}`, `negative_pm10={viol.get('negative_pm10', 0)}`.",
                    ]
                )
            if anom.get("available"):
                cats = anom.get("counts_by_category") or {}
                answer_lines.append(
                    f"- **Anomaly Breakdown:** `data_quality_error={cats.get('data_quality_error', 0)}`, "
                    f"`potentially_unusual_meteorological_event={cats.get('potentially_unusual_meteorological_event', 0)}`, "
                    f"`rolling_14d_temperature_statistical_anomalies={cats.get('rolling_14d_temperature_statistical_anomalies', 0)}`, "
                    f"`isolation_forest_multivariate_anomalies={cats.get('isolation_forest_multivariate_anomalies', 0)}`."
                )
            answer_lines.append("\n*Classification: Verified database analytics, anomaly detection & Kaggle dataset profiling (not live weather forecasts).*")
            return AiChatResponse(
                answer="\n".join(answer_lines),
                intent=intent,
                provider=ProviderExecutionInfo(
                    configured_provider=configured_provider,
                    configured_model=configured_model,
                    active_mode="deterministic_fallback",
                    fallback_triggered=fallback_triggered,
                    fallback_reason=fallback_reason,
                ),
                classifications=_build_classifications(sources),
                tools_called=tools_called,
                sources=sources,
                freshness_summary=_summarize_freshness(sources, fallback_triggered),
                resolved_location=resolved_location,
            )

        # 4. Single-location intents
        loc_name, loc_ctx = _resolve_context_location(request)
        lat: float | None = loc_ctx.get("latitude") if loc_ctx else None
        lon: float | None = loc_ctx.get("longitude") if loc_ctx else None

        if lat is None or lon is None:
            if not loc_name:
                return AiChatResponse(
                    answer=(
                        "Please specify a city, postal code, landmark, or coordinates so I can retrieve live, "
                        "verified weather or air-quality data (no values are ever invented)."
                    ),
                    intent="LOCATION_CLARIFICATION_NEEDED",
                    provider=ProviderExecutionInfo(
                        configured_provider=configured_provider,
                        configured_model=configured_model,
                        active_mode="deterministic_fallback",
                        fallback_triggered=fallback_triggered,
                        fallback_reason=fallback_reason,
                    ),
                    classifications=InformationClassifications(contains_ai_explanation=True),
                    tools_called=tools_called,
                    sources=sources,
                    freshness_summary="Awaiting location specification.",
                    resolved_location=None,
                )

            geo_payload = await call_tool("search_locations", {"query": loc_name, "count": 5})
            candidates = geo_payload.get("results") or []
            if not candidates:
                return AiChatResponse(
                    answer=f"I could not find any geocoded location matching **{loc_name}**. Please check the spelling or supply coordinates.",
                    intent=intent,
                    provider=ProviderExecutionInfo(
                        configured_provider=configured_provider,
                        configured_model=configured_model,
                        active_mode="deterministic_fallback",
                        fallback_triggered=fallback_triggered,
                        fallback_reason=fallback_reason,
                    ),
                    classifications=_build_classifications(sources),
                    tools_called=tools_called,
                    sources=sources,
                    freshness_summary=_summarize_freshness(sources, fallback_triggered),
                    resolved_location=None,
                )
            chosen = candidates[0]
            resolved_location = chosen
            lat = float(chosen["latitude"])
            lon = float(chosen["longitude"])
            display_label = chosen.get("displayName") or chosen.get("name") or loc_name
            ambiguity_note = (
                f"\n*(Note: `{loc_name}` returned {len(candidates)} geocoding candidates; using **{display_label}**.)*"
                if len(candidates) > 1
                else ""
            )
        else:
            resolved_location = loc_ctx
            display_label = loc_name or f"{lat:.4f}, {lon:.4f}"
            ambiguity_note = ""

        # Execute appropriate weather/AQI/historical tools
        if intent == "HISTORICAL_WEATHER_ANALYSIS":
            dates_found = _ISO_DATE_RE.findall(request.message)
            if len(dates_found) >= 2:
                start_d, end_d = min(dates_found[0], dates_found[1]), max(dates_found[0], dates_found[1])
            elif len(dates_found) == 1:
                start_d = end_d = dates_found[0]
            else:
                end_dt = datetime.now(timezone.utc).date() - timedelta(days=3)
                start_dt = end_dt - timedelta(days=6)
                start_d, end_d = start_dt.isoformat(), end_dt.isoformat()

            hist = await call_tool(
                "get_historical_weather",
                {
                    "latitude": lat,
                    "longitude": lon,
                    "start_date": start_d,
                    "end_date": end_d,
                    "location_name": display_label,
                },
            )
            days = hist.get("daily") or []
            dq = hist.get("dataQuality") or {}
            temps = [d["temperatureMeanC"] for d in days if d.get("temperatureMeanC") is not None]
            precips = [d["precipitationSumMm"] for d in days if d.get("precipitationSumMm") is not None]
            avg_t = f"{sum(temps) / len(temps):.1f}°C" if temps else "N/A"
            tot_p = f"{sum(precips):.1f} mm" if precips else "N/A"
            answer = (
                f"### Historical Weather Analysis for **{display_label}** ({start_d} to {end_d}){ambiguity_note}\n"
                f"- **Available Days:** `{dq.get('availableDaysCount', len(days))}` (Missing: `{dq.get('missingDaysCount', 0)}`)\n"
                f"- **Mean Temperature:** `{avg_t}` | **Total Precipitation:** `{tot_p}`\n"
                f"- **Reanalysis Note:** {dq.get('reanalysisLagNote')}\n\n"
                "*Classification: Historical ERA5 meteorological reanalysis (not live station observations).*"
            )
        elif intent == "AIR_QUALITY_EXPLANATION":
            aqi = await call_tool(
                "get_air_quality",
                {"latitude": lat, "longitude": lon, "location_name": display_label},
            )
            cur = aqi.get("current") or {}
            pol = cur.get("pollutants") or {}
            answer = (
                f"### Air Quality Summary for **{display_label}**{ambiguity_note}\n"
                f"- **US AQI:** `{cur.get('usAqi', 'N/A')}` (`{cur.get('usAqiCategory', 'Unavailable')}`)\n"
                f"- **European AQI:** `{cur.get('europeanAqi', 'N/A')}` (`{cur.get('europeanAqiCategory', 'Unavailable')}`)\n"
                f"- **Particulates:** PM2.5 `{pol.get('pm2_5', 'N/A')} µg/m³`, PM10 `{pol.get('pm10', 'N/A')} µg/m³`\n"
                f"- **Gases:** O3 `{pol.get('ozone', 'N/A')}`, NO2 `{pol.get('nitrogen_dioxide', 'N/A')}`, "
                f"SO2 `{pol.get('sulphur_dioxide', 'N/A')}`, CO `{pol.get('carbon_monoxide', 'N/A')} µg/m³`\n"
                f"- **Observed At:** `{cur.get('observedAt')}`\n\n"
                "*Classification: External air-quality monitoring / forecast (Open-Meteo Copernicus CAMS).*"
            )
        elif intent in {"FIVE_DAY_FORECAST_EXPLANATION", "WEATHER_RISK_AND_TRAVEL_SUMMARY"}:
            res_cur, res_fc, res_aqi = await asyncio.gather(
                self._tools.execute_tool(
                    "get_current_weather",
                    {"latitude": lat, "longitude": lon, "location_name": display_label},
                ),
                self._tools.execute_tool(
                    "get_five_day_forecast",
                    {"latitude": lat, "longitude": lon, "location_name": display_label},
                ),
                self._tools.execute_tool(
                    "get_air_quality",
                    {"latitude": lat, "longitude": lon, "location_name": display_label},
                ),
            )
            for _payload, trace, cites in (res_cur, res_fc, res_aqi):
                tools_called.append(trace)
                sources.extend(cites)
            cur_data, fc_data, aqi_data = res_cur[0], res_fc[0], res_aqi[0]
            cur = cur_data.get("current") or {}
            daily = fc_data.get("daily") or []
            aqi_cur = aqi_data.get("current") or {}

            tomorrow_iso = (datetime.now(timezone.utc).date() + timedelta(days=1)).isoformat()
            target_day = next((d for d in daily if d.get("date") == tomorrow_iso), daily[1] if len(daily) > 1 else (daily[0] if daily else None))
            lines = [
                f"### Weather & Travel Outlook for **{display_label}**{ambiguity_note}",
                f"- **Current Conditions (`{cur.get('observedAt')}`):** `{cur.get('temperatureC')}°C` (feels like `{cur.get('apparentTemperatureC')}°C`), "
                f"`{cur.get('weatherDescription')}`, Humidity `{cur.get('relativeHumidityPct')}%`, Wind `{cur.get('windSpeedKph')} km/h`.",
                f"- **Air Quality:** US AQI `{aqi_cur.get('usAqi', 'N/A')}` (`{aqi_cur.get('usAqiCategory', 'Unavailable')}`).",
            ]
            if target_day:
                lines.append(
                    f"- **Highlighted Day (`{target_day.get('date')}`):** `{target_day.get('temperatureMinC')}..{target_day.get('temperatureMaxC')}°C`, "
                    f"Rain Prob `{target_day.get('precipitationProbabilityMaxPct')}%` (`{target_day.get('precipitationSumMm')} mm`), "
                    f"Max Wind `{target_day.get('windSpeedMaxKph')} km/h`, UV Max `{target_day.get('uvIndexMax')}`, `{target_day.get('weatherDescription')}`."
                )
            lines.append("- **5-Day Meteorological Forecast Overview:**")
            for d in daily[:5]:
                lines.append(
                    f"  - `{d.get('date')}`: `{d.get('temperatureMinC')}..{d.get('temperatureMaxC')}°C`, "
                    f"Precip `{d.get('precipitationProbabilityMaxPct')}%` (`{d.get('precipitationSumMm')} mm`), `{d.get('weatherDescription')}`"
                )
            lines.append(
                "\n*Classification: External meteorological forecast & observation (Open-Meteo NWP / CAMS) + AI-generated advisory summary.*"
            )
            answer = "\n".join(lines)
        else:
            cur_data = await call_tool(
                "get_current_weather",
                {"latitude": lat, "longitude": lon, "location_name": display_label},
            )
            cur = cur_data.get("current") or {}
            answer = (
                f"### Current Weather for **{display_label}**{ambiguity_note}\n"
                f"- **Temperature:** `{cur.get('temperatureC')}°C` (Feels like `{cur.get('apparentTemperatureC')}°C`)\n"
                f"- **Condition:** `{cur.get('weatherDescription')}`\n"
                f"- **Humidity:** `{cur.get('relativeHumidityPct')}%` | **Wind:** `{cur.get('windSpeedKph')} km/h` | **Precipitation:** `{cur.get('precipitationMm')} mm`\n"
                f"- **UV Index:** `{cur.get('uvIndex')}` (Today Max `{cur.get('uvIndexMaxToday')}`)\n"
                f"- **Observed At:** `{cur.get('observedAt')}`\n\n"
                "*Classification: External real-time meteorological observation (Open-Meteo).*"
            )

        return AiChatResponse(
            answer=answer,
            intent=intent,
            provider=ProviderExecutionInfo(
                configured_provider=configured_provider,
                configured_model=configured_model,
                active_mode="deterministic_fallback",
                fallback_triggered=fallback_triggered,
                fallback_reason=fallback_reason,
            ),
            classifications=_build_classifications(sources),
            tools_called=tools_called,
            sources=sources,
            freshness_summary=_summarize_freshness(sources, fallback_triggered),
            resolved_location=resolved_location,
        )
