"""Controlled AI tool schemas and backend-grounded executors."""

from __future__ import annotations

import asyncio
import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import httpx

from app.config import Settings, settings
from app.schemas.ai import SourceCitation, ToolTrace

GEMINI_FUNCTION_DECLARATIONS: list[dict[str, Any]] = [
    {
        "name": "search_locations",
        "description": (
            "Search for cities, postal codes, coordinates, or landmarks using the backend geocoding service. "
            "Always call this first when you only have a location name and need coordinates/timezone or disambiguation."
        ),
        "parameters": {
            "type": "object",
            "properties": {
                "query": {"type": "string", "description": "City, postal code, landmark, or lat,lon query"},
                "count": {"type": "integer", "description": "Maximum candidate locations (1-10)"},
            },
            "required": ["query"],
        },
    },
    {
        "name": "get_current_weather",
        "description": "Retrieve real-time current weather conditions and next 24h hourly outlook for exact coordinates.",
        "parameters": {
            "type": "object",
            "properties": {
                "latitude": {"type": "number"},
                "longitude": {"type": "number"},
                "location_name": {"type": "string"},
                "refresh": {"type": "boolean"},
            },
            "required": ["latitude", "longitude"],
        },
    },
    {
        "name": "get_five_day_forecast",
        "description": "Retrieve the 5-day meteorological weather forecast (min/max temp, precipitation, UV, wind) for coordinates.",
        "parameters": {
            "type": "object",
            "properties": {
                "latitude": {"type": "number"},
                "longitude": {"type": "number"},
                "location_name": {"type": "string"},
                "refresh": {"type": "boolean"},
            },
            "required": ["latitude", "longitude"],
        },
    },
    {
        "name": "get_historical_weather",
        "description": "Retrieve historical ERA5 reanalysis daily weather for a validated YYYY-MM-DD date range.",
        "parameters": {
            "type": "object",
            "properties": {
                "latitude": {"type": "number"},
                "longitude": {"type": "number"},
                "start_date": {"type": "string", "description": "YYYY-MM-DD"},
                "end_date": {"type": "string", "description": "YYYY-MM-DD"},
                "location_name": {"type": "string"},
            },
            "required": ["latitude", "longitude", "start_date", "end_date"],
        },
    },
    {
        "name": "get_air_quality",
        "description": "Retrieve live US AQI, European AQI, PM2.5, PM10, CO, NO2, SO2, and O3 concentrations for coordinates.",
        "parameters": {
            "type": "object",
            "properties": {
                "latitude": {"type": "number"},
                "longitude": {"type": "number"},
                "location_name": {"type": "string"},
                "refresh": {"type": "boolean"},
            },
            "required": ["latitude", "longitude"],
        },
    },
    {
        "name": "compare_weather_between_locations",
        "description": "Compare live weather, 5-day outlook, and air quality side by side between two or more cities.",
        "parameters": {
            "type": "object",
            "properties": {
                "locations": {
                    "type": "array",
                    "items": {"type": "string"},
                    "description": "Two to four city/location names to compare",
                }
            },
            "required": ["locations"],
        },
    },
    {
        "name": "get_verified_ml_forecasts",
        "description": (
            "Retrieve a verified 24h ClimateCast ML statistical prediction from trained models for a supported city/coordinates, "
            "or return model availability if no city is provided. Never confuse ML statistical outputs with Open-Meteo meteorological forecasts."
        ),
        "parameters": {
            "type": "object",
            "properties": {
                "location_name": {"type": "string"},
                "latitude": {"type": "number"},
                "longitude": {"type": "number"},
                "target_variable": {
                    "type": "string",
                    "enum": ["temperature_celsius", "feels_like_celsius", "humidity", "wind_kph", "precip_mm"],
                },
                "horizon": {"type": "string", "description": "Currently only '24h' is supported."},
            },
        },
    },
    {
        "name": "get_ml_evaluation_metrics",
        "description": "Retrieve verified baseline vs ML model evaluation metrics (MAE, RMSE, R2, ARIMA comparison, and feature importances).",
        "parameters": {
            "type": "object",
            "properties": {
                "target_variable": {
                    "type": "string",
                    "description": "Optional target variable filter (e.g. temperature_celsius, humidity).",
                }
            },
        },
    },
    {
        "name": "explain_weather_anomaly",
        "description": (
            "Inspect weather anomaly detection results separating data-quality errors, statistical anomalies (Isolation Forest / rolling MAD), "
            "and potentially unusual meteorological events."
        ),
        "parameters": {
            "type": "object",
            "properties": {
                "location_name": {"type": "string", "description": "Optional city filter"},
                "category": {
                    "type": "string",
                    "enum": ["all", "data_quality_error", "statistical_anomaly", "potentially_unusual_meteorological_event"],
                },
            },
        },
    },
    {
        "name": "get_historical_weather_trends",
        "description": "Retrieve historical observed weather trends, seasonal patterns, sample sizes, and date coverage from the cleaned dataset.",
        "parameters": {
            "type": "object",
            "properties": {
                "city": {"type": "string", "description": "Optional city name (omit for global summary)"},
                "variable": {
                    "type": "string",
                    "enum": ["temperature_celsius", "feels_like_celsius", "humidity", "wind_kph", "precip_mm", "air_quality_PM2.5"],
                },
            },
        },
    },
    {
        "name": "compare_historical_and_predicted_weather",
        "description": (
            "Compare historical dataset averages, Open-Meteo 5-day meteorological forecast, and ClimateCast 24h ML statistical prediction "
            "for a given city while explicitly labeling each source."
        ),
        "parameters": {
            "type": "object",
            "properties": {
                "location_name": {"type": "string"},
                "latitude": {"type": "number"},
                "longitude": {"type": "number"},
            },
            "required": ["location_name"],
        },
    },
    {
        "name": "get_weather_analytics",
        "description": (
            "Retrieve persisted database weather analytics and Global Weather Repository anomaly/profiling insights."
        ),
        "parameters": {
            "type": "object",
            "properties": {
                "location_id": {"type": "string"},
                "start_date": {"type": "string"},
                "end_date": {"type": "string"},
            },
        },
    },
]


class WeatherToolExecutor:
    """Executes controlled tools exclusively against real backend endpoints and verified artifacts."""

    def __init__(
        self,
        app_settings: Settings = settings,
        backend_transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        self._settings = app_settings
        self._base_url = app_settings.backend_api_base_url.rstrip("/")
        self._transport = backend_transport

    async def execute_tool(
        self, name: str, args: dict[str, Any]
    ) -> tuple[dict[str, Any], ToolTrace, list[SourceCitation]]:
        now_iso = datetime.now(timezone.utc).isoformat()
        try:
            if name == "search_locations":
                payload = await self._backend_get(
                    "/locations/search",
                    {
                        "q": str(args.get("query", "")).strip(),
                        "count": int(args.get("count", 5)),
                        "includeLandmarks": "true",
                    },
                )
                freshness = payload.get("freshness", {})
                trace = ToolTrace(
                    tool_name=name,
                    arguments=args,
                    success=True,
                    source=str(freshness.get("source", "open-meteo-geocoding")),
                    retrieved_at=freshness.get("retrievedAt", now_iso),
                    cache_status=freshness.get("cacheStatus"),
                    is_stale=bool(freshness.get("isStale", False)),
                )
                cites = [
                    SourceCitation(
                        source=trace.source,
                        category="geocoding_service",
                        retrieved_at=trace.retrieved_at,
                        cache_status=trace.cache_status,
                        is_stale=trace.is_stale,
                    )
                ]
                return payload, trace, cites

            if name == "get_current_weather":
                payload = await self._backend_get(
                    "/weather/current",
                    {
                        "latitude": float(args["latitude"]),
                        "longitude": float(args["longitude"]),
                        **({"locationName": str(args["location_name"])} if args.get("location_name") else {}),
                        **({"refresh": "true"} if args.get("refresh") else {}),
                    },
                )
                freshness = payload.get("freshness", {})
                trace = ToolTrace(
                    tool_name=name,
                    arguments=args,
                    success=True,
                    source=str(freshness.get("source", "open-meteo-forecast")),
                    retrieved_at=freshness.get("retrievedAt", now_iso),
                    observation_time=freshness.get("observationTime"),
                    cache_status=freshness.get("cacheStatus"),
                    is_stale=bool(freshness.get("isStale", False)),
                )
                cites = [
                    SourceCitation(
                        source=trace.source,
                        category="external_meteorological_observation",
                        retrieved_at=trace.retrieved_at,
                        observation_time=trace.observation_time,
                        cache_status=trace.cache_status,
                        is_stale=trace.is_stale,
                    )
                ]
                return payload, trace, cites

            if name == "get_five_day_forecast":
                payload = await self._backend_get(
                    "/weather/forecast",
                    {
                        "latitude": float(args["latitude"]),
                        "longitude": float(args["longitude"]),
                        **({"locationName": str(args["location_name"])} if args.get("location_name") else {}),
                        **({"refresh": "true"} if args.get("refresh") else {}),
                    },
                )
                freshness = payload.get("freshness", {})
                trace = ToolTrace(
                    tool_name=name,
                    arguments=args,
                    success=True,
                    source=str(freshness.get("source", "open-meteo-forecast")),
                    retrieved_at=freshness.get("retrievedAt", now_iso),
                    observation_time=freshness.get("observationTime"),
                    cache_status=freshness.get("cacheStatus"),
                    is_stale=bool(freshness.get("isStale", False)),
                )
                cites = [
                    SourceCitation(
                        source=trace.source,
                        category="external_meteorological_forecast",
                        retrieved_at=trace.retrieved_at,
                        observation_time=trace.observation_time,
                        cache_status=trace.cache_status,
                        is_stale=trace.is_stale,
                    )
                ]
                return payload, trace, cites

            if name == "get_historical_weather":
                payload = await self._backend_get(
                    "/weather/historical",
                    {
                        "latitude": float(args["latitude"]),
                        "longitude": float(args["longitude"]),
                        "start_date": str(args["start_date"]),
                        "end_date": str(args["end_date"]),
                        **({"locationName": str(args["location_name"])} if args.get("location_name") else {}),
                    },
                )
                freshness = payload.get("freshness", {})
                trace = ToolTrace(
                    tool_name=name,
                    arguments=args,
                    success=True,
                    source=str(freshness.get("source", "open-meteo-archive-reanalysis")),
                    retrieved_at=freshness.get("retrievedAt", now_iso),
                    observation_time=freshness.get("observationTime"),
                    cache_status=freshness.get("cacheStatus"),
                    is_stale=bool(freshness.get("isStale", False)),
                )
                cites = [
                    SourceCitation(
                        source=trace.source,
                        category="historical_reanalysis",
                        retrieved_at=trace.retrieved_at,
                        observation_time=trace.observation_time,
                        cache_status=trace.cache_status,
                        is_stale=trace.is_stale,
                    )
                ]
                return payload, trace, cites

            if name == "get_air_quality":
                payload = await self._backend_get(
                    "/weather/air-quality",
                    {
                        "latitude": float(args["latitude"]),
                        "longitude": float(args["longitude"]),
                        **({"locationName": str(args["location_name"])} if args.get("location_name") else {}),
                        **({"refresh": "true"} if args.get("refresh") else {}),
                    },
                )
                freshness = payload.get("freshness", {})
                trace = ToolTrace(
                    tool_name=name,
                    arguments=args,
                    success=True,
                    source=str(freshness.get("source", "open-meteo-air-quality")),
                    retrieved_at=freshness.get("retrievedAt", now_iso),
                    observation_time=freshness.get("observationTime"),
                    cache_status=freshness.get("cacheStatus"),
                    is_stale=bool(freshness.get("isStale", False)),
                )
                cites = [
                    SourceCitation(
                        source=trace.source,
                        category="air_quality_observation",
                        retrieved_at=trace.retrieved_at,
                        observation_time=trace.observation_time,
                        cache_status=trace.cache_status,
                        is_stale=trace.is_stale,
                    )
                ]
                return payload, trace, cites

            if name == "compare_weather_between_locations":
                locations_raw = args.get("locations") or []
                locations_list = [str(x).strip() for x in locations_raw if str(x).strip()][:4]
                if len(locations_list) < 2:
                    raise ValueError("Provide at least two location names to compare.")

                async def fetch_city_bundle(city_name: str) -> dict[str, Any]:
                    geo = await self._backend_get(
                        "/locations/search",
                        {"q": city_name, "count": 3, "includeLandmarks": "true"},
                    )
                    candidates = geo.get("results") or []
                    if not candidates:
                        return {"query": city_name, "found": False, "candidates": []}
                    chosen = candidates[0]
                    lat, lon = chosen["latitude"], chosen["longitude"]
                    cur, fc, aqi = await asyncio.gather(
                        self._backend_get(
                            "/weather/current",
                            {"latitude": lat, "longitude": lon, "locationName": chosen["name"]},
                        ),
                        self._backend_get(
                            "/weather/forecast",
                            {"latitude": lat, "longitude": lon, "locationName": chosen["name"]},
                        ),
                        self._backend_get(
                            "/weather/air-quality",
                            {"latitude": lat, "longitude": lon, "locationName": chosen["name"]},
                        ),
                        return_exceptions=True,
                    )
                    return {
                        "query": city_name,
                        "found": True,
                        "ambiguous_candidates_count": len(candidates),
                        "selected_candidate": chosen,
                        "current": None if isinstance(cur, Exception) else cur,
                        "forecast": None if isinstance(fc, Exception) else fc,
                        "air_quality": None if isinstance(aqi, Exception) else aqi,
                    }

                bundles = await asyncio.gather(*(fetch_city_bundle(c) for c in locations_list))
                payload = {"comparisons": bundles}
                trace = ToolTrace(
                    tool_name=name,
                    arguments=args,
                    success=True,
                    source="open-meteo-comparison",
                    retrieved_at=now_iso,
                    cache_status="LIVE_OR_CACHED",
                )
                cites = [
                    SourceCitation(
                        source="open-meteo-forecast",
                        category="external_meteorological_observation",
                        retrieved_at=now_iso,
                    ),
                    SourceCitation(
                        source="open-meteo-air-quality",
                        category="air_quality_observation",
                        retrieved_at=now_iso,
                    ),
                ]
                return payload, trace, cites

            if name == "get_verified_ml_forecasts":
                from app.ml.inference import MlInferenceError, ModelRegistry

                registry = ModelRegistry(models_dir=self._settings.models_dir)
                model_card_path = self._settings.models_dir / "model_card.json"
                if not model_card_path.is_file():
                    payload = {
                        "available": False,
                        "status": "ml_models_not_yet_trained",
                        "prediction_kind": "CLIMATECAST_ML_STATISTICAL_MODEL",
                        "message": (
                            "ClimateCast ML forecasting models have not been trained yet. "
                            "Do not confuse Open-Meteo meteorological forecasts with ClimateCast ML predictions."
                        ),
                    }
                else:
                    loc_q = args.get("location_name")
                    lat_q = args.get("latitude")
                    lon_q = args.get("longitude")
                    target_v = str(args.get("target_variable") or "temperature_celsius")
                    horizon_q = str(args.get("horizon") or "24h")
                    if not loc_q and (lat_q is None or lon_q is None):
                        card = registry.get_model_card()
                        payload = {
                            "available": True,
                            "status": "ready_specify_location",
                            "prediction_kind": "CLIMATECAST_ML_STATISTICAL_MODEL",
                            "model_version": card.get("model_version"),
                            "eligible_cities_count": card.get("eligible_cities_count"),
                            "supported_horizons": ["24h"],
                            "supported_targets": list(card.get("models_by_target", {}).keys()),
                            "message": "Trained models are ready. Specify an eligible city or coordinates for a 24h statistical ML prediction.",
                        }
                    else:
                        try:
                            pred = registry.predict_24h(
                                location=str(loc_q) if loc_q else None,
                                latitude=float(lat_q) if lat_q is not None else None,
                                longitude=float(lon_q) if lon_q is not None else None,
                                target_variable=target_v,
                                horizon=horizon_q,
                            )
                            payload = {"available": True, **pred}
                        except MlInferenceError as exc:
                            payload = {
                                "available": False,
                                "supported": False,
                                "error_code": exc.code,
                                "message": str(exc),
                                "details": exc.details,
                            }
                trace = ToolTrace(
                    tool_name=name,
                    arguments=args,
                    success=True,
                    source="climatecast-ml-registry",
                    retrieved_at=now_iso,
                )
                cites = [
                    SourceCitation(
                        source="climatecast-ml-registry",
                        category="ml_statistical_prediction",
                        retrieved_at=now_iso,
                    )
                ]
                return payload, trace, cites

            if name == "get_ml_evaluation_metrics":
                model_card_path = self._settings.models_dir / "model_card.json"
                if not model_card_path.is_file():
                    payload = {"available": False, "message": "No model_card.json available yet."}
                else:
                    card = json.loads(model_card_path.read_text(encoding="utf-8"))
                    t_filter = args.get("target_variable")
                    models_dict = card.get("models_by_target", {})
                    if t_filter and t_filter in models_dict:
                        models_dict = {t_filter: models_dict[t_filter]}
                    compact = {}
                    for tgt, info in models_dict.items():
                        compact[tgt] = {
                            "selected_model": info["selected_model"],
                            "beats_all_baselines_on_test": info["beats_all_baselines_on_test"],
                            "splits": info["splits"],
                            "benchmarks": {
                                m_name: {"test": m_vals.get("test")}
                                for m_name, m_vals in info["benchmarks"].items()
                            },
                            "arima_benchmark_sample": info.get("arima_benchmark_sample", []),
                        }
                    payload = {
                        "available": True,
                        "model_version": card.get("model_version"),
                        "trained_at_utc": card.get("trained_at_utc"),
                        "horizon_feasibility": card.get("horizon_feasibility"),
                        "metrics_by_target": compact,
                    }
                trace = ToolTrace(
                    tool_name=name,
                    arguments=args,
                    success=True,
                    source="climatecast-ml-evaluation-card",
                    retrieved_at=now_iso,
                )
                cites = [
                    SourceCitation(
                        source="climatecast-ml-evaluation-card",
                        category="ml_statistical_prediction",
                        retrieved_at=now_iso,
                    )
                ]
                return payload, trace, cites

            if name == "explain_weather_anomaly":
                summary_path = self._settings.reports_dir / "anomaly_summary.json"

                if not summary_path.is_file():
                    payload = {"available": False, "message": "Anomaly summary report has not been generated yet."}
                else:
                    summary = json.loads(summary_path.read_text(encoding="utf-8"))
                    loc_filter = str(args.get("location_name") or "").strip().lower()
                    cat_filter = str(args.get("category") or "all")

                    def _filter_list(items: list[dict[str, Any]]) -> list[dict[str, Any]]:
                        if not loc_filter:
                            return items[:10]
                        return [x for x in items if loc_filter in str(x.get("location", "")).lower()][:10]

                    payload = {
                        "available": True,
                        "counts_by_category": summary.get("counts_by_category"),
                        "isolation_forest_model": summary.get("isolation_forest_model"),
                        "data_quality_errors": (
                            _filter_list(summary.get("data_quality_errors_all", []))
                            if cat_filter in ("all", "data_quality_error")
                            else []
                        ),
                        "unusual_meteorological_events": (
                            _filter_list(summary.get("top_meteorological_events_sample", []))
                            if cat_filter in ("all", "potentially_unusual_meteorological_event")
                            else []
                        ),
                        "statistical_anomalies_rolling_mad": (
                            _filter_list(summary.get("top_rolling_statistical_anomalies", []))
                            if cat_filter in ("all", "statistical_anomaly")
                            else []
                        ),
                        "statistical_anomalies_isolation_forest": (
                            _filter_list(summary.get("top_isolation_forest_anomalies", []))
                            if cat_filter in ("all", "statistical_anomaly")
                            else []
                        ),
                    }
                trace = ToolTrace(
                    tool_name=name,
                    arguments=args,
                    success=True,
                    source="climatecast-anomaly-detector",
                    retrieved_at=now_iso,
                )
                cites = [
                    SourceCitation(
                        source="climatecast-anomaly-detector",
                        category="dataset_analytics",
                        retrieved_at=now_iso,
                    )
                ]
                return payload, trace, cites

            if name == "get_historical_weather_trends":
                from app.ml.analytics import compute_weather_trends
                from app.ml.inference import ModelRegistry

                reg = ModelRegistry(models_dir=self._settings.models_dir)
                cleaned_df = reg.get_cleaned_df()
                city_arg = args.get("city")
                var_arg = str(args.get("variable") or "temperature_celsius")
                trends = compute_weather_trends(cleaned_df, variable=var_arg, city_query=city_arg)
                # Trim monthly_trends slightly for prompt token efficiency while keeping full seasonal + summary stats
                trends_compact = {
                    **trends,
                    "monthly_trends_recent6": trends["monthly_trends"][-6:],
                }
                trends_compact.pop("monthly_trends", None)
                payload = trends_compact
                trace = ToolTrace(
                    tool_name=name,
                    arguments=args,
                    success=True,
                    source="climatecast-historical-analytics",
                    retrieved_at=now_iso,
                )
                cites = [
                    SourceCitation(
                        source="climatecast-historical-analytics",
                        category="dataset_analytics",
                        retrieved_at=now_iso,
                    )
                ]
                return payload, trace, cites

            if name == "compare_historical_and_predicted_weather":
                from app.ml.analytics import compute_weather_trends
                from app.ml.inference import MlInferenceError, ModelRegistry

                loc_name = str(args.get("location_name", "")).strip()
                lat = args.get("latitude")
                lon = args.get("longitude")
                if lat is None or lon is None:
                    geo = await self._backend_get("/locations/search", {"q": loc_name, "count": 1})
                    first = (geo.get("results") or [None])[0]
                    if not first:
                        raise RuntimeError(f"Could not geocode '{loc_name}'.")
                    lat, lon = first["latitude"], first["longitude"]

                open_meteo_fc = await self._backend_get(
                    "/weather/forecast",
                    {"latitude": float(lat), "longitude": float(lon), "locationName": loc_name},
                )
                reg = ModelRegistry(models_dir=self._settings.models_dir)
                try:
                    ml_pred = reg.predict_24h(
                        location=loc_name, latitude=float(lat), longitude=float(lon)
                    )
                except MlInferenceError as exc:
                    ml_pred = {"available": False, "error_code": exc.code, "message": str(exc)}

                try:
                    hist_trends = compute_weather_trends(
                        reg.get_cleaned_df(), variable="temperature_celsius", city_query=loc_name
                    )
                    hist_summary = {
                        "sample_size": hist_trends["sample_size"],
                        "date_range": hist_trends["date_range"],
                        "summary_stats": hist_trends["summary_stats"],
                        "caveat": hist_trends["caveat"],
                    }
                except Exception as exc:
                    hist_summary = {"available": False, "message": str(exc)}

                payload = {
                    "location": loc_name,
                    "historical_observed_dataset": hist_summary,
                    "open_meteo_meteorological_forecast_next_day": (open_meteo_fc.get("daily") or [None])[1]
                    or (open_meteo_fc.get("daily") or [None])[0],
                    "climatecast_ml_24h_prediction": ml_pred,
                }
                trace = ToolTrace(
                    tool_name=name,
                    arguments=args,
                    success=True,
                    source="climatecast-multi-source-comparison",
                    retrieved_at=now_iso,
                )
                cites = [
                    SourceCitation(
                        source="open-meteo-forecast",
                        category="external_meteorological_forecast",
                        retrieved_at=now_iso,
                    ),
                    SourceCitation(
                        source="climatecast-ml-registry",
                        category="ml_statistical_prediction",
                        retrieved_at=now_iso,
                    ),
                    SourceCitation(
                        source="climatecast-historical-analytics",
                        category="dataset_analytics",
                        retrieved_at=now_iso,
                    ),
                ]
                return payload, trace, cites

            if name == "get_weather_analytics":
                records_payload = await self._backend_get(
                    "/weather/records",
                    {
                        "limit": 50,
                        **({"locationId": str(args["location_id"])} if args.get("location_id") else {}),
                        **({"startDate": str(args["start_date"])} if args.get("start_date") else {}),
                        **({"endDate": str(args["end_date"])} if args.get("end_date") else {}),
                    },
                )
                profile_path = Path(__file__).resolve().parents[3] / "reports" / "dataset_profile.json"
                dataset_highlights: dict[str, Any] | None = None
                if profile_path.is_file():
                    prof = json.loads(profile_path.read_text(encoding="utf-8"))
                    dataset_highlights = {
                        "row_count": prof.get("file_metadata", {}).get("row_count"),
                        "unique_countries": prof.get("geography", {}).get("unique_countries"),
                        "unique_country_location_pairs": prof.get("geography", {}).get(
                            "unique_country_location_pairs"
                        ),
                        "domain_sanity_violations": prof.get("outliers", {}).get(
                            "domain_sanity_violations"
                        ),
                        "time_series_feasibility": prof.get("time_series_feasibility"),
                    }

                payload = {
                    "stored_records_count": records_payload.get("pagination", {}).get("total", 0),
                    "stored_records_sample": records_payload.get("items", [])[:10],
                    "global_dataset_profile": dataset_highlights,
                }
                trace = ToolTrace(
                    tool_name=name,
                    arguments=args,
                    success=True,
                    source="climatecast-analytics-store",
                    retrieved_at=now_iso,
                )
                cites = [
                    SourceCitation(
                        source="climatecast-analytics-store",
                        category="dataset_analytics",
                        retrieved_at=now_iso,
                    )
                ]
                return payload, trace, cites

            raise ValueError(f"Unknown tool '{name}'")
        except Exception as exc:
            err_msg = str(exc)
            trace = ToolTrace(
                tool_name=name,
                arguments=args,
                success=False,
                source="tool_execution_error",
                retrieved_at=now_iso,
                error=err_msg,
            )
            return {"error": err_msg}, trace, []

    async def _backend_get(self, path: str, params: dict[str, Any]) -> dict[str, Any]:
        url = f"{self._base_url}{path}"
        async with httpx.AsyncClient(
            timeout=self._settings.request_timeout_seconds,
            transport=self._transport,
        ) as client:
            resp = await client.get(url, params=params)
            body = resp.json()
            if resp.status_code >= 400 or not body.get("success", False):
                err = body.get("error", {}) if isinstance(body, dict) else {}
                raise RuntimeError(
                    f"Backend {path} returned HTTP {resp.status_code}: {err.get('message', resp.text)}"
                )
            return body.get("data", {})
