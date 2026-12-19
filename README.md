# ClimateCast AI

**AI-Powered Global Weather Intelligence & Forecasting Platform**

ClimateCast AI is a modular, production-oriented full-stack weather intelligence system structured as three independently manageable services:

1. **`frontend/`** — React + Vite + TypeScript + Tailwind CSS (Port `5173`)
2. **`backend/`** — Node.js + Express + TypeScript + Prisma ORM + SQLite (Port `4000`)
3. **`ml-service/`** — Python 3.12 (64-bit) + FastAPI + Open-Meteo SDK + Gemini AI Orchestrator + ML Engine (Port `8000`)

---

## Implemented Capabilities (Phases 1–7)

* **Phase 1 — Foundation:** Monorepo structure, TypeScript strict mode, Prisma SQLite persistence, Python 3.12 (64-bit) virtual environment, and health endpoints across all three services.
* **Phase 2 — Kaggle Dataset Profiling:** Unmodified acquisition & read-only profiling of `nelgiriyewithana/global-weather-repository` (`170,928` rows $\times$ `41` columns), `last_updated` temporal audit, and leakage analysis ([dataset_profiling_summary.md](file:///c:/Users/HP/OneDrive/Desktop/PM%20Accelerator/reports/dataset_profiling_summary.md)).
* **Phase 3 — Real-Time Weather API Integration:** Open-Meteo Forecast, Geocoding, Historical Reanalysis Archive, and Air Quality APIs; server-side Google Maps & YouTube Data API v3 integration with no-key fallbacks; 15-minute SQLite freshness caching & stale fallback ([phase3_api_integration_report.md](file:///c:/Users/HP/OneDrive/Desktop/PM%20Accelerator/reports/phase3_api_integration_report.md)).
* **Phase 4 — CRUD, Exports, Python SDK & Gemini AI:**
  * Full REST CRUD for saved locations, global preferences, weather records, forecast snapshots, query history, and AI conversations.
  * Downloadable **JSON**, **CSV**, and **PDF** weather & analytics exports (`/api/v1/exports/weather`).
  * Python `openmeteo-requests` + `requests-cache` + `retry-requests` ML data preparation SDK (`ml-service/app/weather_sdk/`).
  * Configurable **Google Gemini** (`GEMINI_API_KEY` / `GEMINI_MODEL`) function-calling Weather Assistant (`POST /api/v1/ai/chat`) with zero-key deterministic fallback, strict grounding, and source/freshness citations ([phase4_backend_ai_integration_report.md](file:///c:/Users/HP/OneDrive/Desktop/PM%20Accelerator/reports/phase4_backend_ai_integration_report.md)).
* **Phase 5 — Machine Learning Forecasting, Anomaly Detection & Weather Analytics:**
  * Deterministic cleaning (`170,927` rows, `198 / 286` eligible cities) with coordinate canonicalization, sentinel nullification, and `1h`/`6h` horizon rejection ([phase5_data_quality_report.md](file:///c:/Users/HP/OneDrive/Desktop/PM%20Accelerator/reports/phase5_data_quality_report.md)).
  * Baseline-first chronological `24h` forecasting across `5` targets (`xgboost` for `temperature_celsius`, `humidity`, `wind_kph`; `hist_gradient_boosting` for `precip_mm`; honest `persistence_baseline` fallback for `feels_like_celsius`) with `48.0h` purge gaps and univariate `ARIMA(1,1,1)` comparison ([phase5_forecasting_evaluation.md](file:///c:/Users/HP/OneDrive/Desktop/PM%20Accelerator/reports/phase5_forecasting_evaluation.md)).
  * Three-category anomaly detection (physical rules, trailing `14d` MAD Z-score, and multivariate `IsolationForest`) distinguishing sensor errors from meteorological extremes ([phase5_anomaly_detection_report.md](file:///c:/Users/HP/OneDrive/Desktop/PM%20Accelerator/reports/phase5_anomaly_detection_report.md)).
  * Historical trend analytics, Backend `/api/v1/ml/*` proxy with `MlPredictionLog` persistence, live Open-Meteo SDK origin option, and Gemini ML tools ([phase5_ml_implementation_report.md](file:///c:/Users/HP/OneDrive/Desktop/PM%20Accelerator/reports/phase5_ml_implementation_report.md)).
* **Phase 6 — Production Frontend Dashboard (`frontend/`):**
  * Full 12-page React + TypeScript + Tailwind CSS dark-first UI (with light mode toggle), React Router shell, mobile drawer, React Query data caching, interactive Leaflet/OpenStreetMap maps, Recharts telemetry visualizations, global ambiguous-safe search, Gemini AI chat thread persistence, Export Center, and SQLite preference sync ([phase6_frontend_implementation_report.md](file:///c:/Users/HP/OneDrive/Desktop/PM%20Accelerator/reports/phase6_frontend_implementation_report.md)).
* **Phase 7 — Production Readiness & Deployment Configuration:**
  * PostgreSQL schema & initial DDL migration (`backend/prisma/postgresql/`), Express `trust proxy`, Helmet headers, secret-redacted logs, and graceful shutdown.
  * FastAPI `X-Internal-Token` inter-service authentication, configurable `/var/data` storage paths, and artifact SHA-256 verifier (`ml-service/scripts/verify_artifacts.py`).
  * Vercel SPA ([vercel.json](file:///c:/Users/HP/OneDrive/Desktop/PM%20Accelerator/frontend/vercel.json)) and Render Blueprint ([render.yaml](file:///c:/Users/HP/OneDrive/Desktop/PM%20Accelerator/render.yaml)) configuration ([deployment.md](file:///c:/Users/HP/OneDrive/Desktop/PM%20Accelerator/docs/deployment.md), [phase7_production_readiness_report.md](file:///c:/Users/HP/OneDrive/Desktop/PM%20Accelerator/reports/phase7_production_readiness_report.md)).

---

## Prerequisites

* **Node.js** `>= 20` (tested on `v24.13.1`) & **npm**
* **Python 3.12 (64-bit)** (on Windows, invoke explicitly via `py -3.12`; do **not** use 32-bit Python)
* **Git**

---

## Setup Instructions

### 1. Configure Environment Variables

Copy `.env.example` to `.env` in the repository root (and/or service-local `.env` files). Never commit `.env` files or expose API keys in `frontend/`:

```powershell
Copy-Item .env.example .env
Copy-Item backend\.env.example backend\.env
Copy-Item ml-service\.env.example ml-service\.env
```

Optional API keys (server-side only):
* `GEMINI_API_KEY` & `GEMINI_MODEL=gemini-2.5-flash` (AI falls back to deterministic grounded tool execution if omitted)
* `GOOGLE_MAPS_API_KEY` (maps fall back to Open-Meteo Geocoding + OpenStreetMap/Leaflet if omitted)
* `YOUTUBE_API_KEY` (returns structured unavailable status without fake videos if omitted)

### 2. Backend (`backend/`)

```powershell
cd backend
npm install
npx prisma generate
npx prisma db push
npm run typecheck
npm run build
npm test
```

### 3. AI / ML Service (`ml-service/`)

Create the virtual environment explicitly with **Python 3.12 64-bit**:

```powershell
cd ml-service
py -3.12 -m venv .venv
.\.venv\Scripts\pip.exe install -r requirements.txt -r requirements-dev.txt
.\.venv\Scripts\python.exe -m app.ml.cleaner
.\.venv\Scripts\python.exe -m app.ml.trainer
.\.venv\Scripts\python.exe -m app.ml.anomaly
.\.venv\Scripts\python.exe -m pytest -v
```

### 4. Frontend (`frontend/`)

```powershell
cd frontend
npm install
npm run typecheck
npm run build
npm test
```

---

## Running All Three Services

### Option A — One-Click Windows Local Demo Scripts (Recommended)

Start all three services (activating Python 3.12 64-bit, verifying ML artifacts and ports `8000`/`4000`/`5173`, and logging PIDs):

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\start-local-demo.ps1
```

Stop only the tracked demo processes cleanly:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\stop-local-demo.ps1
```

### Option B — Three Terminals

Open three terminals from the repository root:

**Terminal 1 — Python 3.12 FastAPI AI/ML Service (`http://127.0.0.1:8000`)**
```powershell
cd ml-service
.\.venv\Scripts\uvicorn.exe app.main:app --host 127.0.0.1 --port 8000 --reload
```

**Terminal 2 — Node.js Express Backend (`http://localhost:4000`)**
```powershell
cd backend
npm run dev
```

**Terminal 3 — React Vite Frontend (`http://localhost:5173`)**
```powershell
cd frontend
npm run dev
```

---

## Documentation

* [Architecture Overview](file:///c:/Users/HP/OneDrive/Desktop/PM%20Accelerator/docs/architecture.md)
* [Backend REST API Reference](file:///c:/Users/HP/OneDrive/Desktop/PM%20Accelerator/docs/api-reference.md)
* [AI & ML Service Documentation](file:///c:/Users/HP/OneDrive/Desktop/PM%20Accelerator/docs/ml-service.md)
* [Production Deployment Guide](file:///c:/Users/HP/OneDrive/Desktop/PM%20Accelerator/docs/deployment.md)
* [Local Windows Demo Readiness Report](file:///c:/Users/HP/OneDrive/Desktop/PM%20Accelerator/reports/local_demo_readiness_report.md)
* [Project Review & Live Demo Guide](file:///c:/Users/HP/OneDrive/Desktop/PM%20Accelerator/reports/project_review_demo_guide.md)

