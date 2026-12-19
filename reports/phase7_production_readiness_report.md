# ClimateCast AI — Phase 7 Production Readiness & Deployment Report

**Date:** `2026-12-07`  
**Status:** Production-Ready Configuration Prepared & Verified Locally/Staging — **Awaiting Explicit User Approval Before Live Deployment**  
**Deployment Guide:** [deployment.md](file:///c:/Users/HP/OneDrive/Desktop/PM%20Accelerator/docs/deployment.md)

---

## 1. Production Readiness Audit & Remediated Blockers

| # | Area | Finding / Blocker Before Phase 7 | Remediation Applied |
| :-: | :--- | :--- | :--- |
| 1 | **Database Persistence** | SQLite (`dev.db`) on Render's ephemeral container filesystem would lose data across redeploys and lacks migration history. | Added PostgreSQL Prisma schema ([schema.postgresql.prisma](file:///c:/Users/HP/OneDrive/Desktop/PM%20Accelerator/backend/prisma/postgresql/schema.prisma)) + verified initial DDL migration ([migration.sql](file:///c:/Users/HP/OneDrive/Desktop/PM%20Accelerator/backend/prisma/postgresql/migrations/20261207000000_init_postgresql/migration.sql)) while keeping [schema.prisma](file:///c:/Users/HP/OneDrive/Desktop/PM%20Accelerator/backend/prisma/schema.prisma) (`SQLite`) intact for local dev. |
| 2 | **Render Reverse Proxy Rate Limiting** | `express-rate-limit` behind Render's TLS reverse proxy lacked `trust proxy` and throttled `/api/v1/health` probes. | Configured `app.set('trust proxy', env.TRUST_PROXY_HOPS)` (`1` default) and skipped `/api/v1/health*` inside rate limiter ([app.ts](file:///c:/Users/HP/OneDrive/Desktop/PM%20Accelerator/backend/src/app.ts)). |
| 3 | **Backend Shutdown & Logging** | `server.close` lacked a forced timeout fallback, `HOST` binding, and query-param / `X-Internal-Token` log redaction. | Added `HOST=0.0.0.0`, 10s shutdown timer fallback, `unhandledRejection` / `uncaughtException` guards ([index.ts](file:///c:/Users/HP/OneDrive/Desktop/PM%20Accelerator/backend/src/index.ts)), and header/query secret redaction ([app.ts](file:///c:/Users/HP/OneDrive/Desktop/PM%20Accelerator/backend/src/app.ts)). |
| 4 | **ML Service Paths & Model Version Checks** | Hardcoded `DEFAULT_ANOMALY_SUMMARY` ignored env overrides; no startup version verification or inter-service shared secret existed. | Wired `MODELS_DIR`, `DATA_DIR`, `REPORTS_DIR`, `EXPECTED_MODEL_VERSION` (`v1.0.0`), [readiness.py](file:///c:/Users/HP/OneDrive/Desktop/PM%20Accelerator/ml-service/app/ml/readiness.py), [verify_artifacts.py](file:///c:/Users/HP/OneDrive/Desktop/PM%20Accelerator/ml-service/scripts/verify_artifacts.py), startup `lifespan` checks, and `X-Internal-Token` middleware ([main.py](file:///c:/Users/HP/OneDrive/Desktop/PM%20Accelerator/ml-service/app/main.py)). |
| 5 | **Frontend SPA Routing on Vercel** | Missing `vercel.json` caused `404` on direct navigation/reload of React Router paths (`/ml-forecast`, `/assistant`, etc.). | Added [vercel.json](file:///c:/Users/HP/OneDrive/Desktop/PM%20Accelerator/frontend/vercel.json) SPA rewrite `/(.*) -> /index.html` + security headers + explicit missing `VITE_API_BASE_URL` production console guard ([env.ts](file:///c:/Users/HP/OneDrive/Desktop/PM%20Accelerator/frontend/src/config/env.ts)). |
| 6 | **Deployment Infrastructure Manifests** | No Render blueprint or production `.env` templates existed. | Added [render.yaml](file:///c:/Users/HP/OneDrive/Desktop/PM%20Accelerator/render.yaml), `*.env.production.example` files, and [ml-service/.python-version](file:///c:/Users/HP/OneDrive/Desktop/PM%20Accelerator/ml-service/.python-version) (`3.12.3`). |

---

## 2. Production Architecture & Hosting Manifests

```
[Vercel CDN: React/Vite SPA] --HTTPS (VITE_API_BASE_URL)--> [Render Node API :4000 (backend/)]
                                                                   |          |
                                           PostgreSQL (Prisma) <---+          +---> X-Internal-Token + HTTPS
                                                                                         |
                                                                           [Render Python 3.12 ML Service :8000]
                                                                                         |
                                                                           [Render Persistent Disk /var/data]
                                                                           (6 .joblib models + 54.8 MB CSV)
```

* **Frontend (`Vercel`):** [vercel.json](file:///c:/Users/HP/OneDrive/Desktop/PM%20Accelerator/frontend/vercel.json) runs `npm run typecheck && npm run build`, serves `dist/`, rewrites all SPA paths to `/index.html`, and enforces `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, and `Referrer-Policy`.
* **Backend (`Render` Web Service):** Defined in [render.yaml](file:///c:/Users/HP/OneDrive/Desktop/PM%20Accelerator/render.yaml) (`climatecast-backend`, Node runtime, `npm ci && npx prisma generate --schema prisma/postgresql/schema.prisma && npm run build`, `preDeployCommand: npx prisma migrate deploy --schema prisma/postgresql/schema.prisma`, `/api/v1/health` readiness probe).
* **ML Service (`Render` Web Service):** Defined in [render.yaml](file:///c:/Users/HP/OneDrive/Desktop/PM%20Accelerator/render.yaml) (`climatecast-ml-service`, `PYTHON_VERSION=3.12.3`, single-worker Uvicorn `--workers 1 --proxy-headers` to keep RAM under Render Starter limits, `/health` probe, 2 GB persistent disk at `/var/data`).

---

## 3. Environment Variables Reference

No credentials are committed in Git. All secret keys (`sync: false`) are configured via provider dashboards:

| Variable | Service | Secret? | Purpose |
| :--- | :--- | :---: | :--- |
| `VITE_API_BASE_URL` | Frontend (Vercel) | No | Public Render backend API URL (`.../api/v1`) |
| `VITE_WEATHER_REFRESH_INTERVAL_MS` | Frontend (Vercel) | No | Client auto-refresh cadence (`900000` = 15 min) |
| `NODE_ENV` | Backend (Render) | No | `production` |
| `PORT` / `HOST` | Backend (Render) | No | `4000` (or Render `$PORT`) / `0.0.0.0` |
| `TRUST_PROXY_HOPS` | Backend (Render) | No | `1` for Render TLS reverse proxy |
| `DATABASE_URL` | Backend (Render) | Yes | Managed PostgreSQL URI (`postgresql://...`) |
| `CORS_ORIGIN` | Backend (Render) | No | Comma-separated Vercel origin(s), no trailing slash |
| `ML_SERVICE_URL` | Backend (Render) | No | Deployed ML service URL |
| `INTERNAL_SERVICE_TOKEN` | Backend & ML | **Yes** | Shared 32-byte token authenticating Express → FastAPI (`X-Internal-Token`) |
| `GOOGLE_MAPS_API_KEY` | Backend (Render) | **Yes** | Optional server-side Google Places / Geocoding / Static Maps key |
| `YOUTUBE_API_KEY` | Backend (Render) | **Yes** | Optional server-side YouTube Data API v3 key |
| `GEMINI_API_KEY` | ML Service (Render) | **Yes** | Google Gemini API key (sent strictly via `x-goog-api-key` header) |
| `GEMINI_MODEL` | ML Service (Render) | No | `gemini-2.5-flash` (with deterministic fallback) |
| `MODELS_DIR` / `DATA_DIR` / `REPORTS_DIR` | ML Service (Render) | No | `/var/data/models`, `/var/data/data`, `/var/data/reports` |
| `EXPECTED_MODEL_VERSION` | ML Service (Render) | No | `v1.0.0` artifact version guard |

---

## 4. Database Strategy & Continuity

* **Local Development Preserved:** [backend/prisma/dev.db](file:///c:/Users/HP/OneDrive/Desktop/PM%20Accelerator/backend/prisma/dev.db) (`364,544` bytes) and SQLite `schema.prisma` were never altered or wiped.
* **PostgreSQL Production Schema & Migrations:** Generated and validated [backend/prisma/postgresql/schema.prisma](file:///c:/Users/HP/OneDrive/Desktop/PM%20Accelerator/backend/prisma/postgresql/schema.prisma) alongside clean BOM-free baseline SQL in [migration.sql](file:///c:/Users/HP/OneDrive/Desktop/PM%20Accelerator/backend/prisma/postgresql/migrations/20261207000000_init_postgresql/migration.sql) covering all 10 models (`Location`, `WeatherRecord`, `ForecastSnapshot`, `ExternalMediaCache`, `ApiCacheEntry`, `AiConversation`, `AiMessage`, `MlPredictionLog`, `AppPreference`, `WeatherQueryHistory`) and all foreign keys / unique constraints / indexes.
* **Backups:** Automated Render PostgreSQL daily snapshots + manual `pg_dump` before schema migrations + `/var/data` Persistent Disk backups for the `~5.57 MB` `.joblib` models and `54.82 MB` cleaned CSV.

---

## 5. Production Readiness Checklist & Security Audit Results

| Check | Scope | Result (Latest Verified Run) |
| :--- | :--- | :--- |
| **Frontend Build & Types** | `frontend/` (`tsc -b --noEmit`, `vite build`) | **Passed** (`0` TS errors; `dist/` built in `1.78s`) |
| **Frontend Test Suite** | `frontend/` (`vitest run`) | **Passed** (`2` files, `5/5` tests passed) |
| **Backend Types & Build** | `backend/` (`tsc --noEmit`, `tsc`) | **Passed** (`0` TS errors) |
| **Backend Test Suite & Security** | `backend/` (`vitest run`, incl. [productionSecurity.test.ts](file:///c:/Users/HP/OneDrive/Desktop/PM%20Accelerator/backend/src/tests/productionSecurity.test.ts)) | **Passed** (`10` test files, `22/22` tests passed: Helmet headers, `x-powered-by` disabled, strict CORS allowlist & rejection, `X-Internal-Token` forwarding, CRUD, exports, AI, ML proxy) |
| **Prisma Schema Validation** | SQLite & PostgreSQL schemas (`prisma:validate`, `prisma:validate:pg`) | **Passed** (`valid`) |
| **ML Service Artifact Check** | [verify_artifacts.py](file:///c:/Users/HP/OneDrive/Desktop/PM%20Accelerator/ml-service/scripts/verify_artifacts.py) | **Passed** (`version_match: true` `v1.0.0`, `eligible_cities_count: 198`, `dataset_ready: true` `52.28` MiB, `missing_artifacts: []`, `sha_mismatches: []`, `joblib_load_errors: []`) |
| **ML Service Test Suite** | `ml-service/` (`pytest -v`) | **Passed** (`23/23` tests passed in `18.31s`, including `X-Internal-Token` `401`/`200` enforcement) |
| **Production Staging Smoke Test** | `NODE_ENV=production`, `ENVIRONMENT=production`, `INTERNAL_SERVICE_TOKEN` | **Passed** (`PHASE7_PROD_STAGING_PASSED`: direct `:18000` unauth `401`, CORS allowlist enforced, `New Delhi` ML 24h `31.855 °C`) |
| **Secret Leak Scan** | `frontend/src`, `frontend/dist/assets`, `backend/src`, `backend/dist`, `ml-service/app`, configs, docs | **Clean** (`0` exposed keys; `.env*` & `dev.db` excluded by `.gitignore`) |
| **Raw Dataset Integrity** | `data/raw/GlobalWeatherRepository.csv` SHA-256 | **Verified** (`be39946635a451996421eaaacfba0d0b5727c6a599f3a57566f79ec2ac8ecb56`) |

---

## 6. Visual Verification Status & Checklist

* **Browser Automation Limitation:** Chrome DevTools browser verification could not attach to a live Chrome instance on this host (`Could not find DevToolsActivePort at C:\Users\HP\AppData\Local\Google\Chrome\User Data\DevToolsActivePort`), so automated desktop/mobile screenshots were not captured.
* **DOM / Responsive / Functional Verification Completed:** Interactive routes, mobile slide-over drawer (`dialog`), dark/light mode classes, search disambiguation, ML constraints, anomaly separation, `Unavailable` pollutant handling, and AI chat rendering passed automated jsdom tests (`Vitest + React Testing Library`), plus live 3-service E2E verification across `:5173` / `:4000` / `:8000`.
* **Manual / Post-Deploy Visual Checklist:** Documented in [docs/deployment.md §6](file:///c:/Users/HP/OneDrive/Desktop/PM%20Accelerator/docs/deployment.md#L69-L77) covering desktop (`1440x900`), mobile (`390x844`), sidebar/drawer, Recharts tooltips, Leaflet maps, AI Assistant, Forecast cards, and JSON/CSV/PDF export downloads.

---

## 7. Known Limitations & Pending User Approval

1. **ML Artifacts Size vs Git Exclusion:** `models/*.joblib` (`~5.57 MB`) and `data/processed/global_weather_cleaned_v1.csv` (`54.82 MB`) are gitignored and must be uploaded to Render's `/var/data` Persistent Disk during initial deployment (`python scripts/verify_artifacts.py` verifies completeness).
2. **Process RSS Telemetry on Windows vs Linux:** `get_process_rss_mb()` returns `None` locally on Python 3.12 Windows (`ctypes` `WinDLL`), while Linux containers on Render report `resource.getrusage` RSS natively.
3. **Vite Vendor Chunk Size:** `frontend/dist/assets/index-BBHW9hcz.js` is `1,141.47 kB` (`327.87 kB` gzipped); builds cleanly and serves with `immutable` caching via Vercel.
4. **Pending User Approval Before Provisioning:**
   - Confirm deployment targets (**Vercel** Hobby/Pro for frontend + **Render** Starter/Free PostgreSQL + Starter Persistent Disk Web Service for ML service — note Render Persistent Disk requires a paid Render instance tier, whereas Render Free PostgreSQL expires after 30 days on Free plans).
   - Provide target `CORS_ORIGIN`, `ML_SERVICE_URL`, `BACKEND_API_BASE_URL`, `INTERNAL_SERVICE_TOKEN`, and approval to execute deployment.
