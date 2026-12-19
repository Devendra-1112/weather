# ClimateCast AI — Local Windows Demonstration Readiness Report

**Status:** Ready for Local Demonstration on Windows  
**Workspace:** `c:\Users\HP\OneDrive\Desktop\PM Accelerator`  

---

## 1. Local Service URLs & Process Scripts

| Component | Local URL | Startup Command | Logs Directory |
| :--- | :--- | :--- | :--- |
| **React + Vite Frontend** | `http://localhost:5173` | `node node_modules\vite\bin\vite.js --host localhost --port 5173 --strictPort` | `logs/frontend.out.log`, `logs/frontend.err.log` |
| **Node.js Express Backend** | `http://localhost:4000` | `node dist\index.js` | `logs/backend.out.log`, `logs/backend.err.log` |
| **Python FastAPI ML Service** | `http://127.0.0.1:8000` (and `http://localhost:8000`) | `ml-service\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000` | `logs/ml-service.out.log`, `logs/ml-service.err.log` |

### Startup & Shutdown Scripts

1. **Startup:** [`scripts/start-local-demo.ps1`](../scripts/start-local-demo.ps1)
   - Run from repository root in Windows PowerShell:
     ```powershell
     powershell -ExecutionPolicy Bypass -File .\scripts\start-local-demo.ps1
     ```
   - Verifies required environment files (`backend\.env`, `ml-service\.env`) and notes when `frontend\.env` is omitted (`frontend/src/config/env.ts` defaults to `http://localhost:4000/api/v1` and `900000` ms refresh interval).
   - Activates `ml-service\.venv\Scripts\Activate.ps1` and asserts **Python 3.12.3 (64-bit)**.
   - Confirms `backend\prisma\dev.db`, `backend\dist\index.js` (building automatically if missing), `frontend\node_modules\vite\bin\vite.js`, and all ML artifacts (`ml-service\scripts\verify_artifacts.py`) are ready.
   - Verifies ports `8000`, `4000`, and `5173` are free before spawning services.
   - Starts ML Service (`8000`), Backend (`4000`), and Frontend (`5173`) sequentially, waits on each `/health` endpoint (`/health`, `/api/v1/health/system`, `/health`), automatically cleans up partial processes on any startup error, and records tracked PIDs in `logs/local-demo-pids.json`.

2. **Shutdown:** [`scripts/stop-local-demo.ps1`](../scripts/stop-local-demo.ps1)
   - Run from repository root in Windows PowerShell:
     ```powershell
     powershell -ExecutionPolicy Bypass -File .\scripts\stop-local-demo.ps1
     ```
   - Reads `logs/local-demo-pids.json`, validates both PID and `processName`, terminates only the tracked demo process trees via `taskkill.exe /PID <pid> /T /F`, deletes `logs/local-demo-pids.json`, and confirms ports `5173`, `4000`, and `8000` have 0 listening sockets.

---

## 2. Automated Verification Summary

### A. Static Checks, Builds & Unit/Integration Test Suites

| Layer | Command | Result |
| :--- | :--- | :--- |
| **ML Artifacts** | `ml-service\.venv\Scripts\python.exe scripts\verify_artifacts.py` | **PASS** — `model_version: v1.0.0`, `version_match: true`, 5 forecaster models loaded (`temperature_celsius:xgboost`, `feels_like_celsius:persistence_baseline`, `humidity:xgboost`, `wind_kph:xgboost`, `precip_mm:hist_gradient_boosting`), `isolation_forest_ready: true`, `dataset_ready: true` (`52.28` MB cleaned dataset, `198` eligible cities), 0 missing artifacts, 0 SHA-256 mismatches. |
| **Python ML Tests** | `ml-service\.venv\Scripts\python.exe -m pytest -v` | **23 passed, 0 failed** (1 warning). |
| **Backend Checks** | `npm run typecheck && npm run build && npm test` | **PASS** — TypeScript clean; Vitest **22 passed, 0 failed** across **10 test files**. |
| **Frontend Checks** | `npm run typecheck && npm run build && npm test` | **PASS** — TypeScript + Vite build (`2952` modules) clean; Vitest **8 passed, 0 failed** across **2 test files**. |

### B. Live End-to-End Local Runtime Verification (`2026-12-10` Update)

Executed start/stop script lifecycle checks, comprehensive multi-flow runtime verification, and final `2026-12-10` morning refreshes:

- **Process Lifecycle & Port Hygiene:**
  - Startup brought up `ml-service` (`PID 29884`), `backend` (`PID 28412`), and `frontend` (`PID 16456`) with healthy status responses across all three URLs.
  - Shutdown script (`scripts/stop-local-demo.ps1`) was verified cleanly in start->verify->stop tests, releasing ports `5173`, `4000`, and `8000` cleanly.
- **SQLite & Prisma Connectivity (`backend/prisma/dev.db`):**
  - Connected via `PrismaClient`; existing development data preserved without reset or deletion (post-refresh row counts: `location: 13`, `weatherRecord: 39`, `forecastSnapshot: 65`, `apiCacheEntry: 87`, `mlPredictionLog: 42`, `appPreference: 1`, `weatherQueryHistory: 203`, `aiConversation: 9`, `aiMessage: 23`). Synthetic CRUD test locations and probe AI threads created during verification were deleted immediately after validation.
- **Frontend Routes, Theme Contrast & UX Hardening (`http://localhost:5173`):**
  - Verified HTTP `200` on `/`, `/health` (`"status": "healthy"`), Vite HMR compiled modules, and all 12 React Router routes (`/`, `/live-weather`, `/forecast`, `/historical`, `/ml-forecast`, `/air-quality`, `/anomalies`, `/analytics`, `/assistant`, `/locations`, `/exports`, `/settings`).
  - Frontend-to-backend CORS verified: `GET http://localhost:4000/api/v1/health/system` with `Origin: http://localhost:5173` returned `Access-Control-Allow-Origin: http://localhost:5173`.
  - Added Weather Podcast Audio Briefing playback & `.txt` transcript export (`BriefingAudioPlayer.tsx` + `speechBriefing.ts`), actionable browser/OS geolocation permission guidance (`LocationSearchBar.tsx`), `UNSUPPORTED_LOCATION` city-scope switcher (`MlForecastPage.tsx`), `AnalyticsPage.tsx` quick-scope presets, parallelized Gemini tool execution (`asyncio.gather` + `65s`/`75s` AI chat timeouts), and light/dark mode contrast fixes (`App.test.tsx` tests theme toggle, geolocation denied UX, ML scope notice, and audio briefing controls).
  - *Honest verification boundary:* Frontend SPA route delivery and component DOM behavior were verified via Vite HTTP checks and Vitest; live Chrome DevTools automation was unavailable because `C:\Users\HP\AppData\Local\Google\Chrome\User Data\DevToolsActivePort` is not active locally.
- **Open-Meteo Weather, Disambiguation, Air Quality & Historical Reanalysis:**
  - Location search (`GET /api/v1/locations/search?q=Hyderabad&count=5`) returned 5 candidates spanning multiple countries (`IN`, `PK`) for disambiguation.
  - Live weather (`GET /api/v1/weather/current` for New Delhi): HTTP `200` (`temperatureC: 20.8`).
  - Five-day forecast (`GET /api/v1/weather/forecast`): HTTP `200`, `5` forecast days returned.
  - Historical weather (`GET /api/v1/weather/historical` `2025-12-01`..`2025-12-07`): HTTP `200`, `7` daily records returned.
  - Air quality (`GET /api/v1/weather/air-quality`): HTTP `200`, US & EU AQI metrics returned.
- **Saved Locations CRUD & Preferences:**
  - Verified `GET /api/v1/locations`, `GET /api/v1/preferences`, `POST /api/v1/locations`, `PATCH /api/v1/locations/:id`, and `DELETE /api/v1/locations/:id`.
- **ML Forecasting, Batch City Comparison, Anomaly Detection & Trends:**
  - 24h forecast (`POST /api/v1/ml/forecast` for New Delhi `temperature_celsius`): HTTP `200` (`predicted_value: 31.855 °C`, `model_name: xgboost`).
  - Horizon guard (`horizon: "1h"`): HTTP `422` validation rejection.
  - Multi-city batch forecast (`POST /api/v1/ml/forecast/batch` New Delhi + London): HTTP `200` (`succeeded: 2`).
  - Dataset anomaly summary (`GET /api/v1/ml/anomalies/summary`): HTTP `200` (`cleaned_eligible_rows_audited: 166996`).
  - Anomaly detection (`POST /api/v1/ml/anomalies/detect` with extreme/sentinel values): HTTP `200`.
  - Climate analytics trends (`GET /api/v1/ml/analytics/trends?variable=temperature_celsius&city=New+Delhi&compare_with=London`): HTTP `200`.
- **Gemini AI Weather Assistant & Tool Calling:**
  - `GET /api/v1/health/system` reported `ai.configured_provider: "gemini"`, `ai.configured_model: "gemini-2.5-flash"`, `ai.api_key_configured: true`, `ai.active_mode: "gemini_api"`.
  - `GET http://127.0.0.1:8000/internal/ai/status?verify_remote=true` verified `models/gemini-2.5-flash` (`available: true`).
  - Live `POST /api/v1/ai/chat` ("What is the current weather in Tokyo and should I carry an umbrella?") returned HTTP `200` with `active_mode: "gemini_api"`, `fallback_triggered: false`, invoked `search_locations` and `get_current_weather` tools, and passed conversation `GET`/`PATCH`/`DELETE` cleanup.
- **Data Exports:**
  - JSON (`GET /api/v1/exports/weather?format=json&scope=all`): HTTP `200`, `23,869` bytes.
  - CSV (`GET /api/v1/exports/weather?format=csv&scope=all`): HTTP `200`, `4,610` bytes.
  - PDF (`GET /api/v1/exports/weather?format=pdf&scope=all`): HTTP `200`, `2,953` bytes (`%PDF-` signature verified).

### C. Internal Authentication & Secret Hygiene Verification

- **Backend-to-ML `X-Internal-Token` Check:** Local development `.env` files run with `INTERNAL_SERVICE_TOKEN` unset (`internal_auth_configured: false`). Both `ml-service/tests/test_health.py` (`test_internal_service_token_middleware_enforced_when_configured`) and an isolated ephemeral localhost ML server check (`INTERNAL_SERVICE_TOKEN` set in process env only) verified that `/api/v1/ml/status` rejects unauthenticated requests with HTTP `401` and accepts requests carrying matching `X-Internal-Token` with HTTP `200`. Backend services (`MlBridgeService` and `AiService`) forward `X-Internal-Token` automatically whenever `INTERNAL_SERVICE_TOKEN` is set in both `.env` files.
- **Secret Leak Scan:** Scanned `44` files across `frontend/src`, built `frontend/dist/assets`, and `logs/*.log` after live runs — **0 API keys or token patterns detected**.
