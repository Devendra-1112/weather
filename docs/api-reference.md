# ClimateCast AI — REST API Reference

Base URL for Backend API: `http://localhost:4000/api/v1`  
Direct ML Service URL (internal/advanced): `http://127.0.0.1:8000`

All Express errors use a consistent envelope:
```json
{
  "success": false,
  "error": { "code": "ERROR_CODE", "message": "...", "details": {} }
}
```

---

## 1. Health Endpoints

* **`GET /api/v1/health`** — Express, SQLite connection, cache TTL, and upstream integration configuration readiness (`openMeteo`, `googleMapsConfigured`, `youtubeConfigured`).
* **`GET /api/v1/health/system`** — Aggregated backend + Python ML Service health (`python` interpreter `64-bit` status, `ai.active_mode`, `ml.packages`, `ml.models_loaded`, `ml.dataset_ready`).
* **`GET :8000/health`** — Direct FastAPI health check.

---

## 2. Locations, Preferences & Maps (`/api/v1/locations`, `/api/v1/preferences`)

* **`GET /api/v1/locations/search?q=&count=&includeLandmarks=`** — Open-Meteo geocoding with explicit `ambiguous` / `requiresDisambiguation` flags and optional Google Places landmark enrichment.
* **`GET /api/v1/locations/map-preview`** — Map metadata with OpenStreetMap/Leaflet fallback when `GOOGLE_MAPS_API_KEY` is omitted.
* **`GET /api/v1/locations/map-image`** — Static map image proxy (`503 GOOGLE_MAPS_NOT_CONFIGURED` if unconfigured).
* **`GET|POST /api/v1/locations`** & **`GET|PUT|PATCH|DELETE /api/v1/locations/:id`** — Saved locations CRUD with coordinate deduplication (`409 DUPLICATE_LOCATION`), pagination, filtering (`isSaved`, `isFavorite`), and sorting.
* **`GET|PUT /api/v1/preferences`** — Read and update global `AppPreference` settings (`temperatureUnit`, `windSpeedUnit`, `precipitationUnit`, `autoRefreshIntervalMs`, `defaultLocationId`).

---

## 3. Weather, Forecasts, Historical Archive, Air Quality & Records (`/api/v1/weather`)

* **`GET /api/v1/weather/current?latitude=&longitude=&timezone=&refresh=`** — Real-time weather, WMO weather description, 24h hourly slice, and SQLite 15-minute cache metadata (`HIT` / `MISS` / `REFRESHED` / `STALE_FALLBACK`).
* **`GET /api/v1/weather/forecast?latitude=&longitude=&timezone=&refresh=`** — 5-day daily forecast (`tempMaxC`, `tempMinC`, precipitation probability, UV max, sunrise/sunset) and hourly timeline.
* **`GET /api/v1/weather/historical?latitude=&longitude=&start_date=&end_date=`** — Open-Meteo ERA5 historical reanalysis (`isLiveObservation: false`, `dataType: "historical_reanalysis"`).
* **`GET /api/v1/weather/air-quality?latitude=&longitude=&refresh=`** — US AQI, European AQI, PM2.5, PM10, CO, NO2, SO2, O3.
* **`GET|POST /api/v1/weather/records`** & **`GET|PUT|PATCH|DELETE /api/v1/weather/records/:id`** — Verified weather snapshot CRUD.
* **`GET|POST /api/v1/weather/forecasts/records`** & **`GET|PUT|PATCH|DELETE /api/v1/weather/forecasts/records/:id`** — Saved forecast snapshot CRUD.
* **`GET /api/v1/weather/history-queries`** & **`DELETE /api/v1/weather/history-queries/:id`** — Weather query history management.
* **`GET /api/v1/media/youtube?location=&maxResults=&refresh=`** — Embeddable location videos (`available: false` cleanly when key omitted).

---

## 4. Data Exports (`/api/v1/exports`)

* **`GET /api/v1/exports/weather?format=json|csv|pdf&scope=&locationId=&start_date=&end_date=`** — Exports verified records (`scope`: `all`, `current`, `forecast`, `historical`, `air_quality`, `locations`, `analytics`) with units, timestamps, and provenance metadata.

---

## 5. Phase 5 Machine Learning, Anomaly Detection & Analytics (`/api/v1/ml/*`)

Proxied identically by Backend (`/api/v1/ml/*`) and served directly by FastAPI (`/api/v1/ml/*`).

* **`GET /api/v1/ml/status`** — Reports `status` (`ready` vs `models_not_loaded`), `model_version`, `trained_at_utc`, `eligible_cities_count` (`198`), `supported_targets`, `horizon_feasibility`, and `isolation_forest_ready`.
* **`POST /api/v1/ml/forecast`** — Generate verified `24h` statistical ML forecast.
  * Body: `{ "location": "New Delhi", "target_variable": "temperature_celsius", "horizon": "24h", "use_live_sdk_origin": false }` (or `{ "latitude": ..., "longitude": ... }`).
  * Supported `target_variable` values: `temperature_celsius`, `feels_like_celsius`, `humidity`, `wind_kph`, `precip_mm`.
  * Returns `200` with `prediction` (`value`, `unit`, `origin_observed_value`), `confidence_interval_90pct` (`lower`, `upper`, `validation_residual_std`), `model_name`, `beats_baselines_on_test`, `evaluation_metrics`, and `data_provenance`.
  * Returns `422 UNSUPPORTED_HORIZON` for `1h` or `6h`, `422 UNSUPPORTED_LOCATION` for unsupported cities/coordinates (`>100 km` from eligible repository cities), and `503 MODEL_UNAVAILABLE` if models are missing.
* **`POST /api/v1/ml/forecast/batch`** — Batch up to `20` `MlForecastRequest` items, returning per-item `{ success, data | error }` outcomes without aborting the batch on unsupported cities/horizons.
* **`POST /api/v1/ml/anomalies/detect`** — Evaluates `1–100` observations through physical range rules + trained `IsolationForest`, categorizing every finding strictly into `data_quality_error`, `statistical_anomaly`, or `potentially_unusual_meteorological_event`.
* **`GET /api/v1/ml/anomalies/summary`** — Returns dataset-wide anomaly audit summary (`reports/anomaly_summary.json`).
* **`GET /api/v1/ml/models`** — Model metadata catalog (`model_version`, artifact SHA-256 hashes, split date ranges, uncertainty quantiles, `43` feature names).
* **`GET /api/v1/ml/metrics?target=`** — Full chronological validation and test metrics across `persistence_baseline`, `city_month_mean_baseline`, `ridge_regression`, `hist_gradient_boosting`, `random_forest`, `xgboost`, top-15 feature importances, per-city evaluation, and `ARIMA(1,1,1)` sample comparison.
* **`GET /api/v1/ml/analytics/trends?variable=&city=&compare_with=`** — Computes historical summary statistics, monthly trends, seasonal breakdowns, OLS slope/year, PM2.5 Spearman correlations, and the `~2.4-year` short-term dataset caveat (`compare_with` triggers two-city historical comparison). Supported `variable` values: `temperature_celsius`, `feels_like_celsius`, `humidity`, `wind_kph`, `precip_mm`, `pressure_mb`, `air_quality_PM2.5`, `air_quality_Ozone`.

---

## 6. AI Assistant & Conversations (`/api/v1/ai/*`)

* **`POST /api/v1/ai/chat`** — Sends message (`conversationId` optional) through `WeatherAiOrchestrator`. Invokes Google Gemini (`gemini-2.5-flash`) function calling (or deterministic grounded fallback) across `11` weather, export, ML forecast, ML metrics, anomaly, and historical trend tools.
* **`GET /api/v1/ai/conversations`**, **`GET|PATCH|PUT|DELETE /api/v1/ai/conversations/:id`** — Persistent conversation history management.
* **`GET :8000/internal/ai/status?verify_remote=false|true`** — FastAPI LLM provider configuration check.
