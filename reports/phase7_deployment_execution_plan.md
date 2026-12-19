# ClimateCast AI — Phase 7 Final Deployment Execution Plan

**Date:** `2026-12-07`  
**Status:** Execution Plan Prepared — **No Cloud Resources Provisioned & No Deployments Triggered Yet**  
**Source Manifests & Templates Audited:**
* [render.yaml](file:///c:/Users/HP/OneDrive/Desktop/PM%20Accelerator/render.yaml)
* [vercel.json](file:///c:/Users/HP/OneDrive/Desktop/PM%20Accelerator/frontend/vercel.json)
* [deployment.md](file:///c:/Users/HP/OneDrive/Desktop/PM%20Accelerator/docs/deployment.md)
* [frontend/.env.production.example](file:///c:/Users/HP/OneDrive/Desktop/PM%20Accelerator/frontend/.env.production.example)
* [backend/.env.production.example](file:///c:/Users/HP/OneDrive/Desktop/PM%20Accelerator/backend/.env.production.example)
* [ml-service/.env.production.example](file:///c:/Users/HP/OneDrive/Desktop/PM%20Accelerator/ml-service/.env.production.example)
* [backend/package.json](file:///c:/Users/HP/OneDrive/Desktop/PM%20Accelerator/backend/package.json)
* [ml-service/.python-version](file:///c:/Users/HP/OneDrive/Desktop/PM%20Accelerator/ml-service/.python-version) & [verify_artifacts.py](file:///c:/Users/HP/OneDrive/Desktop/PM%20Accelerator/ml-service/scripts/verify_artifacts.py)

> **Important Notice on Placeholders & Costs:** All hostnames (`<VERCEL_FRONTEND_URL>`, `<RENDER_BACKEND_URL>`, `<RENDER_ML_URL>`) and tokens (`<GENERATED_INTERNAL_SERVICE_TOKEN>`, `<YOUR_*_KEY>`) below are placeholders assigned only after you approve provisioning. Deploying `climatecast-ml-service` with a Render Persistent Disk (`/var/data`) and `climatecast-backend` on Starter plans incurs paid Render charges.

---

## 1. Exact Render Service Creation Instructions (`climatecast-ml-service` & `climatecast-backend`)

You can provision both Render web services and PostgreSQL cleanly using the existing Blueprint [render.yaml](file:///c:/Users/HP/OneDrive/Desktop/PM%20Accelerator/render.yaml) (`Render Dashboard → New → Blueprint`), or create them manually with these exact verified parameters:

### A. Python ML Service (`climatecast-ml-service`)
* **Service Type:** Render Web Service (`runtime: python`)
* **Repository Root Directory (`.`, Monorepo Root):** `.` (matches `render.yaml` so relative paths resolve cleanly)
* **Python Version:** `3.12.3` (set via `PYTHON_VERSION=3.12.3` and [ml-service/.python-version](file:///c:/Users/HP/OneDrive/Desktop/PM%20Accelerator/ml-service/.python-version))
* **Plan:** `starter` (required because Render Persistent Disks are unsupported on the free web tier)
* **Persistent Disk:** `name: climatecast-ml-storage`, `mountPath: /var/data`, `sizeGB: 2` *(Note: web services with attached disks stop briefly during deploys rather than rolling zero-downtime)*
* **Build Command:**
  ```bash
  pip install --upgrade pip && pip install -r ml-service/requirements.txt
  ```
* **Start Command:**
  ```bash
  cd ml-service && uvicorn app.main:app --host 0.0.0.0 --port $PORT --workers 1 --proxy-headers --forwarded-allow-ips='*'
  ```
  *(Single Uvicorn worker keeps the `52.28 MiB` cleaned DataFrame + 6 joblib artifacts in one shared memory space instead of duplicating RAM per worker.)*
* **Health Check Path:** `/health`

### B. Node.js Backend (`climatecast-backend`)
* **Service Type:** Render Web Service (`runtime: node`)
* **Root Directory:** `backend`
* **Plan:** `starter` (or `free` for non-production evaluation; `starter` recommended to avoid cold sleep timeouts on Open-Meteo/AI calls)
* **Build Command:**
  ```bash
  npm ci && npx prisma generate --schema prisma/postgresql/schema.prisma && npm run build
  ```
* **Pre-Deploy Command:**
  ```bash
  npx prisma migrate deploy --schema prisma/postgresql/schema.prisma
  ```
* **Start Command:**
  ```bash
  npm run start
  ```
  *(Executes `node dist/index.js`, binding `HOST=0.0.0.0` on Render's injected `PORT` with `TRUST_PROXY_HOPS=1`.)*
* **Health Check Path:** `/api/v1/health`

---

## 2. PostgreSQL Creation & Migration Instructions

### A. Provision Database (`climatecast-postgres`)
* Via Blueprint (`render.yaml`) or manually in `Render Dashboard → New → PostgreSQL`:
  * **Name:** `climatecast-postgres`
  * **Database Name:** `climatecast`
  * **User:** `climatecast_app`
  * **Plan Note:** `render.yaml` currently specifies `plan: free` (Render Free Postgres instances expire after 30 days; upgrade to a managed paid plan such as `basic_256mb` / `starter` before long-term production use).
* Wire `DATABASE_URL` in `climatecast-backend` directly from Render's `climatecast-postgres` `connectionString` (`fromDatabase` in `render.yaml`). Ensure SSL is enabled (`?sslmode=require` if connecting externally).

### B. Schema & Initial Migration Execution
Local development continues using [backend/prisma/schema.prisma](file:///c:/Users/HP/OneDrive/Desktop/PM%20Accelerator/backend/prisma/schema.prisma) (`sqlite` / `dev.db`). Production uses the PostgreSQL schema and initial migration DDL generated in:
* Schema: [backend/prisma/postgresql/schema.prisma](file:///c:/Users/HP/OneDrive/Desktop/PM%20Accelerator/backend/prisma/postgresql/schema.prisma)
* Lock file: [migration_lock.toml](file:///c:/Users/HP/OneDrive/Desktop/PM%20Accelerator/backend/prisma/postgresql/migrations/migration_lock.toml) (`provider = "postgresql"`)
* Migration SQL: [migration.sql](file:///c:/Users/HP/OneDrive/Desktop/PM%20Accelerator/backend/prisma/postgresql/migrations/20261207000000_init_postgresql/migration.sql)

When `climatecast-backend` deploys on Render:
1. Build generates the PostgreSQL Prisma Client:
   `npx prisma generate --schema prisma/postgresql/schema.prisma`
2. `preDeployCommand` applies all pending migrations idempotently before traffic switches:
   `npx prisma migrate deploy --schema prisma/postgresql/schema.prisma`
3. Verify schema parity on any future release via `npm run prisma:validate:pg` (note: do **not** run `npx prisma db push --force-reset` in production).

---

## 3. Exact Environment Variables Per Service (Secrets vs Non-Secrets)

### A. Render ML Service (`climatecast-ml-service`)
| Variable | Classification | Value / Format |
| :--- | :---: | :--- |
| `PYTHON_VERSION` | Config | `3.12.3` |
| `ENVIRONMENT` | Config | `production` |
| `ML_HOST` | Config | `0.0.0.0` |
| `MODELS_DIR` | Config | `/var/data/models` |
| `DATA_DIR` | Config | `/var/data/data` |
| `REPORTS_DIR` | Config | `/var/data/reports` |
| `EXPECTED_MODEL_VERSION` | Config | `v1.0.0` |
| `BACKEND_API_BASE_URL` | Config | `<RENDER_BACKEND_URL>/api/v1` |
| `WEATHER_CACHE_TTL_SECONDS` | Config | `900` |
| `REQUEST_TIMEOUT_SECONDS` | Config | `15.0` |
| `OPEN_METEO_FORECAST_URL` | Config | `https://api.open-meteo.com/v1/forecast` |
| `OPEN_METEO_ARCHIVE_URL` | Config | `https://archive-api.open-meteo.com/v1/archive` |
| `LLM_PROVIDER` | Config | `gemini` |
| `GEMINI_MODEL` | Config | `gemini-2.5-flash` |
| `GEMINI_API_BASE_URL` | Config | `https://generativelanguage.googleapis.com/v1beta` |
| `LLM_ALLOW_DETERMINISTIC_FALLBACK` | Config | `"true"` |
| `GEMINI_API_KEY` | **SECRET** | `<YOUR_GEMINI_API_KEY>` (never log/expose; sent via `x-goog-api-key`) |
| `INTERNAL_SERVICE_TOKEN` | **SECRET** | `<GENERATED_32_BYTE_HEX_TOKEN>` (must match backend exactly) |

### B. Render Node Backend (`climatecast-backend`)
| Variable | Classification | Value / Format |
| :--- | :---: | :--- |
| `NODE_ENV` | Config | `production` |
| `HOST` | Config | `0.0.0.0` |
| `PORT` | Config | Managed by Render `$PORT` (local fallback `4000`) |
| `TRUST_PROXY_HOPS` | Config | `"1"` |
| `DATABASE_URL` | **SECRET** | Managed Render PostgreSQL `connectionString` (`postgresql://...`) |
| `CORS_ORIGIN` | Config | `<VERCEL_FRONTEND_URL>` (exact origin, no trailing slash) |
| `ML_SERVICE_URL` | Config | `<RENDER_ML_URL>` (or Render private network address if internal service) |
| `INTERNAL_SERVICE_TOKEN` | **SECRET** | `<GENERATED_32_BYTE_HEX_TOKEN>` (must match ML service exactly) |
| `WEATHER_CACHE_TTL_SECONDS` | Config | `"900"` |
| `MEDIA_CACHE_TTL_SECONDS` | Config | `"86400"` |
| `HISTORICAL_CACHE_TTL_SECONDS` | Config | `"86400"` |
| `REQUEST_TIMEOUT_MS` | Config | `"10000"` |
| `RATE_LIMIT_WINDOW_MS` | Config | `"60000"` |
| `RATE_LIMIT_MAX_REQUESTS` | Config | `"120"` |
| `GOOGLE_MAPS_API_KEY` | **SECRET (Optional)** | `<YOUR_GOOGLE_MAPS_KEY>` or leave empty for OSM/Leaflet fallback |
| `YOUTUBE_API_KEY` | **SECRET (Optional)** | `<YOUR_YOUTUBE_KEY>` or leave empty for graceful unavailable state |

### C. Vercel Frontend (`frontend/`)
| Variable | Classification | Value / Format |
| :--- | :---: | :--- |
| `VITE_API_BASE_URL` | Public Config | `<RENDER_BACKEND_URL>/api/v1` |
| `VITE_WEATHER_REFRESH_INTERVAL_MS` | Public Config | `900000` |

> **Security Rule:** NEVER add `GEMINI_API_KEY`, `GOOGLE_MAPS_API_KEY`, `YOUTUBE_API_KEY`, `DATABASE_URL`, or `INTERNAL_SERVICE_TOKEN` to Vercel (`frontend/`). Anything prefixed `VITE_` is embedded publicly in `frontend/dist/assets/*.js`.

---

## 4. Vercel Frontend Deployment Instructions

1. In **Vercel Dashboard → Add New → Project**, import the Git repository.
2. Configure Project Settings:
   * **Root Directory:** `frontend`
   * **Framework Preset:** `Vite` (automatically reads [frontend/vercel.json](file:///c:/Users/HP/OneDrive/Desktop/PM%20Accelerator/frontend/vercel.json))
   * **Build Command:** `npm run typecheck && npm run build`
   * **Output Directory:** `dist`
3. Set **Environment Variables** (`Production` and optionally `Preview`):
   * `VITE_API_BASE_URL=<RENDER_BACKEND_URL>/api/v1`
   * `VITE_WEATHER_REFRESH_INTERVAL_MS=900000`
4. Trigger deployment. Confirm [frontend/vercel.json](file:///c:/Users/HP/OneDrive/Desktop/PM%20Accelerator/frontend/vercel.json) rewrites `/(.*)` to `/index.html` (preventing 404 on deep routes like `/ml-forecast` or `/assistant`) and applies `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, and `Referrer-Policy`.

---

## 5. Production API URLs & Two-Pass CORS Configuration Procedure

Because Render and Vercel assign final public hostnames upon initial creation, configure cross-service URLs in strict order:

1. **Generate Shared Internal Token First (Locally, Never Commit):**
   ```bash
   openssl rand -hex 32
   ```
   *(Or in PowerShell: `[Convert]::ToHexString((1..32 | ForEach-Object { Get-Random -Maximum 256 })).ToLower()` — keep in password manager / Render secret env only.)*
2. **Pass 1 — Create Render Blueprint (`climatecast-postgres`, `climatecast-ml-service`, `climatecast-backend`):**
   * Temporarily set `CORS_ORIGIN=http://localhost:5173`, `ML_SERVICE_URL=https://placeholder.invalid`, and `BACKEND_API_BASE_URL=https://placeholder.invalid` if needed for initial Render provisioning.
3. **Pass 2 — Wire Render Service-to-Service URLs:**
   * Copy assigned `<RENDER_ML_URL>` → set `ML_SERVICE_URL=<RENDER_ML_URL>` on `climatecast-backend`.
   * Copy assigned `<RENDER_BACKEND_URL>` → set `BACKEND_API_BASE_URL=<RENDER_BACKEND_URL>/api/v1` on `climatecast-ml-service`.
   * *(Ensure no trailing slashes on `ML_SERVICE_URL`, `VITE_API_BASE_URL`, or `CORS_ORIGIN`.)*
4. **Pass 3 — Deploy Vercel Frontend:**
   * Set `VITE_API_BASE_URL=<RENDER_BACKEND_URL>/api/v1` in Vercel and deploy to obtain `<VERCEL_FRONTEND_URL>`.
5. **Pass 4 — Lock Backend CORS Allowlist:**
   * Update `CORS_ORIGIN=<VERCEL_FRONTEND_URL>` (or comma-separated `<VERCEL_FRONTEND_URL>,<VERCEL_CUSTOM_DOMAIN>` if using a custom domain; see `parseAllowedOrigins` in [app.ts](file:///c:/Users/HP/OneDrive/Desktop/PM%20Accelerator/backend/src/app.ts)).
   * Do **not** use `*` in production. Note Express restarts cleanly after updating Render env vars.

---

## 6. Internal Service Authentication Configuration

* **Protected Surface:** In [ml-service/app/main.py](file:///c:/Users/HP/OneDrive/Desktop/PM%20Accelerator/ml-service/app/main.py), `internal_service_auth_middleware` intercepts every request matching `/api/v1/ml*` or `/internal/*` whenever `INTERNAL_SERVICE_TOKEN` is non-empty, performing constant-time `hmac.compare_digest` verification against header `X-Internal-Token` (`401 UNAUTHORIZED_INTERNAL_CALL` if missing/mismatched).
* **Public Probes:** `/` and `/health` remain accessible without `X-Internal-Token` so Render platform health checks succeed cleanly, while `ml-service` omits secrets from `/health` (`internal_auth_configured: true|false` boolean only).
* **Backend Outbound Forwarding:** `MlBridgeService`, `AiService`, and `/api/v1/health/system` attach `X-Internal-Token` automatically from `env.INTERNAL_SERVICE_TOKEN`. Express `pinoHttp` redacts `req.headers["x-internal-token"]` and `req.headers["x-goog-api-key"]`.
* **ML-to-Backend Tool Callbacks:** When Gemini tool execution inside `ml-service` calls `<RENDER_BACKEND_URL>/api/v1/...`, those requests traverse public Express routes under `RATE_LIMIT_MAX_REQUESTS=120/min`. Monitor rate-limit headers during high AI concurrency and increase `RATE_LIMIT_MAX_REQUESTS` if multi-tool AI traffic scales.

---

## 7. Persistent Model Artifact & Dataset Storage (`/var/data`)

All 6 serialized `.joblib` models (`~5.57 MB` total) and the cleaned repository CSV (`54.82 MB` = `52.28 MiB`) are excluded from Git by `.gitignore` and must be placed onto the Render Persistent Disk mounted at `/var/data` on `climatecast-ml-service`:

```text
/var/data/
├── models/
│   ├── forecaster_temperature_celsius_24h.joblib
│   ├── forecaster_feels_like_celsius_24h.joblib
│   ├── forecaster_humidity_24h.joblib
│   ├── forecaster_wind_kph_24h.joblib
│   ├── forecaster_precip_mm_24h.joblib
│   ├── anomaly_isolation_forest.joblib
│   └── model_card.json
├── data/processed/
│   ├── global_weather_cleaned_v1.csv
│   └── cleaning_manifest_v1.json
└── reports/
    └── anomaly_summary.json
```

### Initial Upload & Verification Steps
1. Because Render mounts `/var/data` empty on first creation, create directories inside the Render shell (`climatecast-ml-service → Shell`):
   ```bash
   mkdir -p /var/data/models /var/data/data/processed /var/data/reports
   ```
2. Upload verified local files over SSH/SCP (or pull from a private temporary signed object-storage archive and remove the archive immediately after extraction — **never commit binaries or datasets into Git**).
3. Verify checksums, model version (`v1.0.0`), and unpickling inside Render Shell:
   ```bash
   cd ml-service && python scripts/verify_artifacts.py
   ```
   Confirm `"artifact_files_ok": true`, `"version_match": true`, `"dataset_ready": true`, `"sha_mismatches": []`, and `"joblib_load_errors": []`.
4. Restart `climatecast-ml-service` cleanly from Render Dashboard so startup `lifespan` logs `models=5/v1.0.0 version_match=True dataset_ready=True`.

---

## 8. Database Backup & Recovery Procedure

### A. Automated & Manual PostgreSQL Backups
1. **Render Managed Backups:** Enable automated daily PostgreSQL backups/snapshots inside Render `climatecast-postgres` Settings (note: automated scheduled backups require a paid PostgreSQL plan on Render).
2. **Pre-Migration Logical Dump (Run before any future schema migration):**
   ```bash
   pg_dump "$DATABASE_URL" --format=custom --no-owner --file="climatecast_backup_$(date +%Y%m%d_%H%M%S).dump"
   ```
3. **Recovery / Restore:**
   * Either trigger Point-in-Time Recovery / Restore Backup in Render PostgreSQL Dashboard, **or** restore a `.dump` cleanly into a fresh PostgreSQL instance:
     ```bash
     pg_restore --clean --if-exists --no-owner --dbname="$TARGET_DATABASE_URL" climatecast_backup_YYYYMMDD_HHMMSS.dump
     ```
4. **ML Disk Backup:** Snapshot `/var/data` (or retain deterministic reproducibility by keeping local SHA-256 verified artifacts matching `model_card.json` & `cleaning_manifest_v1.json`).

---

## 9. Health-Check & Post-Deployment Smoke-Test Commands

Execute these read-only / non-destructive verification commands after provisioning and wiring URLs (replace placeholders first):

```bash
# 1. Verify ML Service Health & Artifact Readiness
curl -fsS "<RENDER_ML_URL>/health"

# 2. Verify Unauthenticated Direct ML Call Fails Closed (Expect HTTP 401)
curl -i -s "<RENDER_ML_URL>/api/v1/ml/status"

# 3. Verify Backend & Integrated System Health
curl -fsS "<RENDER_BACKEND_URL>/api/v1/health"
curl -fsS "<RENDER_BACKEND_URL>/api/v1/health/system"

# 4. Verify CORS Allowlist Enforcement (Allowed vs Blocked Origin)
curl -i -s -H "Origin: <VERCEL_FRONTEND_URL>" "<RENDER_BACKEND_URL>/api/v1/ml/status"
curl -i -s -H "Origin: https://untrusted.example.org" "<RENDER_BACKEND_URL>/api/v1/ml/status"

# 5. Verify Real Weather, 24h ML Inference, Unsupported 1h Rejection (422), Anomaly & Analytics
curl -fsS "<RENDER_BACKEND_URL>/api/v1/weather/current?latitude=28.6139&longitude=77.2090&locationName=New%20Delhi"
curl -fsS -X POST "<RENDER_BACKEND_URL>/api/v1/ml/forecast" \
  -H "Content-Type: application/json" \
  -d '{"location":"New Delhi","target_variable":"temperature_celsius","horizon":"24h"}'
curl -i -s -X POST "<RENDER_BACKEND_URL>/api/v1/ml/forecast" \
  -H "Content-Type: application/json" \
  -d '{"location":"New Delhi","target_variable":"temperature_celsius","horizon":"1h"}'
curl -fsS "<RENDER_BACKEND_URL>/api/v1/ml/anomalies/summary"
curl -fsS "<RENDER_BACKEND_URL>/api/v1/ml/analytics/trends?variable=temperature_celsius&city=New%20Delhi"

# 6. Verify AI Chat & Exports (Clean up test conversation ID afterward)
curl -fsS -X POST "<RENDER_BACKEND_URL>/api/v1/ai/chat" \
  -H "Content-Type: application/json" \
  -d '{"message":"What is the current weather and 24h ML prediction for New Delhi?"}'
curl -fsS "<RENDER_BACKEND_URL>/api/v1/exports/weather?format=json&scope=all" -o /tmp/export.json
curl -fsS "<RENDER_BACKEND_URL>/api/v1/exports/weather?format=csv&scope=all" -o /tmp/export.csv
curl -fsS "<RENDER_BACKEND_URL>/api/v1/exports/weather?format=pdf&scope=all" -o /tmp/export.pdf

# 7. Verify Vercel SPA Deep-Route Fallback Returns HTTP 200
curl -I -s "<VERCEL_FRONTEND_URL>/ml-forecast"
```

Complete the live browser visual verification checklist from [docs/deployment.md §6](file:///c:/Users/HP/OneDrive/Desktop/PM%20Accelerator/docs/deployment.md#L69-L77) across desktop (`1440x900`) and mobile (`390x844`).

---

## 10. Rollback Procedure

### A. Frontend Rollback (Vercel)
* In **Vercel Dashboard → Deployments**, select the last known healthy production deployment and click **Instant Rollback** (takes effect atomically at the edge without rebuilding).
* Ensure any `VITE_*` environment variable change triggers an explicit redeploy if rolling back past an API contract change.

### B. Backend Rollback (Render `climatecast-backend`)
* In **Render Dashboard → `climatecast-backend` → Events**, choose the prior healthy commit/build and click **Rollback to this deploy**.
* **If a schema migration occurred:** Do **not** leave an older Prisma Client pointing at an incompatible modified table. Restore the pre-migration PostgreSQL backup (`pg_restore` / Render snapshot) matching the rolled-back build, then redeploy the prior backend release.

### C. ML Service & Artifacts Rollback (Render `climatecast-ml-service`)
* **Code Rollback:** Click **Rollback to this deploy** in Render Events for `climatecast-ml-service`.
* **Artifact Rollback:** Before overwriting `/var/data/models` in future model upgrades, stage versioned backups under `/var/data/backups/v1.0.0/`. To revert, restore `/var/data/models`, `/var/data/data`, and `/var/data/reports` from backup, set `EXPECTED_MODEL_VERSION` back cleanly, run `python scripts/verify_artifacts.py`, and restart `climatecast-ml-service`.

---

**Ready for Approval:** Nothing has been deployed or provisioned. Confirm if you would like to proceed with provisioning and executing this plan (including paid Render Starter / PostgreSQL / Disk plan authorization and secret entry in Render & Vercel dashboards).
