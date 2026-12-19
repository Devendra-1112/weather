# Health Check & Service Contract (Phase 1)

All three ClimateCast AI services expose independent health endpoints for readiness checks, orchestration, and monitoring.

## Endpoints

1. **Frontend (`http://localhost:5173`)**:
   - Serves Vite React SPA + static `/health.json` metadata (`service`, `status`, `refreshIntervalMs`).
2. **Backend (`http://localhost:4000/api/v1/health`)**:
   - Returns HTTP `200` when Express + SQLite (via Prisma) are healthy, or `503` if database check fails.
   - Also exposes `GET /api/v1/health/system` which checks downstream connectivity to `ml-service` without failing if `ml-service` is stopped.
3. **AI / ML Service (`http://localhost:8000/health`)**:
   - Returns HTTP `200` with Python interpreter version, architecture (`64bit`), configured `llm_provider`, `llm_key_configured` boolean (never the key), and `deterministic_fallback_enabled` flag.
