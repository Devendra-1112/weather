# ClimateCast AI — Architecture Overview

ClimateCast AI is organized as three decoupled, independently manageable services sharing clean REST/JSON interfaces and server-side credential isolation.

---

## 1. Service Topology

| Service | Stack | Default Port | Responsibility |
| :--- | :--- | :---: | :--- |
| **Frontend** (`frontend/`) | React 19 + TypeScript + Vite + Tailwind CSS | `5173` | Client UI shell (Dashboard UI planned next) |
| **Backend API** (`backend/`) | Node.js + Express + TypeScript + Prisma ORM + SQLite (`backend/prisma/dev.db`) | `4000` | External Weather API integration, 15-min SQLite caching, CRUD persistence, JSON/CSV/PDF exports, `/api/v1/ml/*` proxy & prediction logging, `/api/v1/ai/*` conversation orchestration gateway |
| **AI & ML Service** (`ml-service/`) | Python `3.12` (64-bit) + FastAPI + scikit-learn + XGBoost + statsmodels + Open-Meteo Python SDK + Gemini API | `8000` | Dataset profiling/cleaning, causal feature engineering, 24h forecasting models, multi-layer anomaly detection, historical analytics, and Gemini function-calling Weather AI |

```
[Frontend :5173] ---> [Backend Express API :4000] ---> [SQLite via Prisma (dev.db)]
                             |                                  ^
                             +---> Open-Meteo Forecast / Geocoding / Archive / Air Quality
                             +---> Optional Google Maps & YouTube Data API v3 (server-only keys)
                             +---> [Python FastAPI ML Service :8000]
                                          |
                                          +---> Serialized Models & Model Card (models/*.joblib, model_card.json)
                                          +---> Cleaned Repository & Reports (data/processed/, reports/)
                                          +---> Open-Meteo Python SDK (.cache.sqlite, 900s TTL)
                                          +---> Google Gemini API (x-goog-api-key header, fallback if unset)
```

---

## 2. Database Schema (`backend/prisma/schema.prisma`)

SQLite (`dev.db`) stores ten core tables managed via Prisma:
* **`Location`:** Deduplicated canonical locations (`normalizedKey` unique), saved/favorite flags, `customLabel`, `preferredUnits`, notes, coordinates, elevation, and timezone.
* **`WeatherRecord`:** Verified live snapshots and historical ERA5 reanalysis records (`recordType`, `observedAt`, temperature, humidity, wind, precipitation, UV, PM2.5/PM10/CO/NO2/SO2/O3, `dataSource`, optional `rawPayloadJson`).
* **`ForecastSnapshot`:** 5-day daily forecast snapshots cached per `(locationId, forecastDate)` with TTL expiry.
* **`ApiCacheEntry`:** 15-minute configurable TTL (`WEATHER_CACHE_TTL_SECONDS=900`) cache with `observationTime`, `fetchedAt`, `hitCount`, and stale-fallback support.
* **`ExternalMediaCache`:** Provider-keyed (`youtube`, `google_places`) SQLite cache for media/landmarks.
* **`AppPreference`:** Global unit preferences and `autoRefreshIntervalMs=900000`.
* **`WeatherQueryHistory`:** Query history ledger with date ranges and cache status.
* **`AiConversation` & `AiMessage`:** Multi-turn conversation threads recording `intent`, `toolsCalledJson`, `sourcesJson`, `freshnessSummary`, `providerUsed`, and latency.
* **`MlPredictionLog`:** Audit log of ML predictions served through `POST /api/v1/ml/forecast` (stores `modelName`, `modelVersion`, `targetMetric`, `horizonLabel`, `predictedValue`, `errorMarginRmse`, `datasetVersion`, and sanitized `inputFeaturesJson`).

---

## 3. Data Provenance & Security Boundaries

* **Separation of Forecast Kinds:** Live Open-Meteo weather forecasts (`open-meteo`), ERA5 historical reanalysis (`open-meteo-archive`), ClimateCast ML statistical predictions (`CLIMATECAST_ML_STATISTICAL_MODEL`), and AI narrative explanations are strictly typed and labeled separately across all APIs and AI tool citations.
* **No Fabricated Data:** Missing sensor values or gaps in `GlobalWeatherRepository.csv` are never interpolated across missing days; unsupported horizons (`1h`, `6h`) and ineligible cities (`<180` unique days or `<75%` coverage) fail loudly with HTTP `422`.
* **Credential Isolation:** `GEMINI_API_KEY`, `GOOGLE_MAPS_API_KEY`, and `YOUTUBE_API_KEY` are loaded exclusively server-side (`backend/.env` and `ml-service/.env`, gitignored) and never bundled into `frontend/`. URL parameters containing API keys are redacted automatically in backend logs/errors (`httpClient.ts`).
