# ClimateCast AI — Production Deployment & Operations Guide

> **Note:** No public URLs are live until you approve deployment and provision resources on Vercel and Render.

---

## 1. Deployment Topology

| Component | Platform | Root Directory | Persistent Storage |
| :--- | :--- | :--- | :--- |
| **Frontend** | Vercel (Static Vite SPA) | `frontend` | Stateless CDN + `vercel.json` SPA rewrites |
| **Backend API** | Render Web Service (Node 20/24) | `backend` | Render PostgreSQL (`climatecast-postgres`) |
| **AI & ML Service** | Render Web Service (Python `3.12.3` 64-bit) | `.` (Monorepo Root) | Render Persistent Disk (`/var/data`, 2 GB) |

---

## 2. Database Migration & Backup Strategy

* **Development (Preserved):** `backend/prisma/schema.prisma` (`provider = "sqlite"`, local `backend/prisma/dev.db`) remains unchanged.
* **Production (`PostgreSQL`):** [backend/prisma/postgresql/schema.prisma](file:///c:/Users/HP/OneDrive/Desktop/PM%20Accelerator/backend/prisma/postgresql/schema.prisma) and initial SQL migration [migration.sql](file:///c:/Users/HP/OneDrive/Desktop/PM%20Accelerator/backend/prisma/postgresql/migrations/20261207000000_init_postgresql/migration.sql) create all 10 tables, foreign keys, unique constraints, and indexes.
* **Migration Command (Render `preDeployCommand`):**
  ```bash
  npx prisma migrate deploy --schema prisma/postgresql/schema.prisma
  ```
* **Backup Strategy:**
  * Enable automated daily PostgreSQL backups in Render Dashboard (or run scheduled `pg_dump "$DATABASE_URL" > climatecast_$(date +%F).sql`).
  * Keep pre-trained ML artifacts (`models/*.joblib`, `models/model_card.json`, `reports/anomaly_summary.json`, `data/processed/global_weather_cleaned_v1.csv`, `cleaning_manifest_v1.json`) backed up alongside Render Persistent Disk snapshots (`/var/data`).

---

## 3. ML Artifacts & Persistent Disk Setup (`/var/data`)

Trained models (`~5.57 MB`) and the cleaned daily dataset (`54.82 MB`) are excluded from Git via `.gitignore`. Before sending ML traffic in production, copy the verified local artifacts to the Render ML service disk (`/var/data`):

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

Verify artifact integrity on the container shell with:
```bash
cd ml-service && python scripts/verify_artifacts.py
```

---

## 4. Environment Variables Summary

Refer to `.env.production.example` in [frontend/](file:///c:/Users/HP/OneDrive/Desktop/PM%20Accelerator/frontend/.env.production.example), [backend/](file:///c:/Users/HP/OneDrive/Desktop/PM%20Accelerator/backend/.env.production.example), and [ml-service/](file:///c:/Users/HP/OneDrive/Desktop/PM%20Accelerator/ml-service/.env.production.example).

* **Shared Internal Secret (`INTERNAL_SERVICE_TOKEN`):** Generate a 32-byte random token (e.g., `openssl rand -hex 32`) and configure the identical value in both `climatecast-backend` and `climatecast-ml-service`. Express attaches `X-Internal-Token`; FastAPI verifies it with `hmac.compare_digest` on `/api/v1/ml/*` and `/internal/*`.
* **Vercel Frontend:** Set `VITE_API_BASE_URL` to your deployed Render backend URL (`https://<backend-host>.onrender.com/api/v1`). Never place `GEMINI_API_KEY`, `GOOGLE_MAPS_API_KEY`, `YOUTUBE_API_KEY`, or `INTERNAL_SERVICE_TOKEN` in Vercel environment variables.

---

## 5. Step-by-Step Deployment Sequence (Execute Only After Approval)

1. **Provision Render Services via Blueprint:** Connect repository on Render using [render.yaml](file:///c:/Users/HP/OneDrive/Desktop/PM%20Accelerator/render.yaml). Supply secret `envVars` (`GEMINI_API_KEY`, matching `INTERNAL_SERVICE_TOKEN`, optional `GOOGLE_MAPS_API_KEY` / `YOUTUBE_API_KEY`, initial `CORS_ORIGIN`).
2. **Upload Verified ML Artifacts:** Sync `models/`, `data/processed/`, and `reports/anomaly_summary.json` onto `/var/data` on `climatecast-ml-service`, then run `python scripts/verify_artifacts.py`.
3. **Wire Cross-Service URLs:** Update `ML_SERVICE_URL` on `climatecast-backend` and `BACKEND_API_BASE_URL` on `climatecast-ml-service` with exact Render hostnames. Verify `GET /api/v1/health/system` returns `backend=healthy`, `mlService.status=healthy`, `models_loaded: 5`, `version_match: true`, `dataset_ready: true`.
4. **Deploy Frontend on Vercel:** Import repository with Root Directory `frontend`, confirm [vercel.json](file:///c:/Users/HP/OneDrive/Desktop/PM%20Accelerator/frontend/vercel.json) is detected, set `VITE_API_BASE_URL`, build & deploy, then update Render `CORS_ORIGIN` to the exact Vercel origin (`https://<app>.vercel.app`, no trailing slash).

---

## 6. Post-Deployment Visual Verification Checklist

- [ ] **Desktop Layout (`1440x900`) & Light/Dark Toggle:** Sidebar navigation visible, zero horizontal overflow, theme persists across reload.
- [ ] **Mobile Layout (`390x844`) & Drawer:** Hamburger button opens accessible slide-over navigation; charts & tables stay within viewport width.
- [ ] **Global Search & Map (`/locations`, `/`):** Ambiguous search (e.g., `"Hyderabad"`) prompts disambiguation; Leaflet + OpenStreetMap tiles render selected city marker without console errors.
- [ ] **Live Weather, Forecast & Historical (`/live-weather`, `/forecast`, `/historical`):** Recharts tooltips display exact units; ERA5 coverage & lag notes show clearly.
- [ ] **ML Forecasting (`/ml-forecast`):** Only `24h` horizon is selectable (`1h`/`6h` disabled with reasons); `feels_like_celsius` displays honest persistence fallback note.
- [ ] **Air Quality (`/air-quality`) & Anomalies (`/anomalies`):** Missing pollutants display `Unavailable` (not `0`); anomaly tabs separate data errors, statistical outliers, and meteorological events.
- [ ] **AI Assistant (`/assistant`) & Export Center (`/exports`):** Gemini chat replies cite sources/timestamps without exposing keys; JSON, CSV, and PDF downloads succeed.
