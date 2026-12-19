# ClimateCast AI — Project Review & Live Demonstration Guide

**Prepared For:** Local Windows Demonstration (`http://localhost:5173`)  
**Workspace:** `c:\Users\HP\OneDrive\Desktop\PM Accelerator`

---

## 1. Quick Startup & Shutdown Tomorrow Morning

If your laptop restarted or went to sleep overnight cleanly:

1. **Check status / start all three services:**
   ```powershell
   powershell -ExecutionPolicy Bypass -File .\scripts\start-local-demo.ps1
   ```
   *(If ports `8000`, `4000`, or `5173` report a stale entry from sleep/hibernate, run `.\scripts\stop-local-demo.ps1` first, then run `start-local-demo.ps1` again.)*
2. **Open the live dashboard:**
   - **Frontend Dashboard:** `http://localhost:5173`
   - **Backend Health API:** `http://localhost:4000/api/v1/health/system`
   - **ML Service Health API:** `http://127.0.0.1:8000/health`
3. **Stop cleanly after the review:**
   ```powershell
   powershell -ExecutionPolicy Bypass -File .\scripts\stop-local-demo.ps1
   ```

---

## 2. System Architecture Talking Points (End-to-End Flow)

1. **Three-Tier Service Separation:**
   - **Frontend (`frontend/`, port `5173`):** React 19, TypeScript, Vite, Tailwind CSS, React Router (12 pages), Recharts, Leaflet + OpenStreetMap, React Query, and Axios. Uses Vite proxy/defaults targeting `http://localhost:4000/api/v1` — **never** holds `GEMINI_API_KEY` or talks directly to the internal Python ML port.
   - **Backend Gateway (`backend/`, port `4000`):** Node.js + Express + TypeScript + Zod + Prisma ORM + SQLite (`backend/prisma/dev.db`). Acts as the single public REST gateway, handles rate limiting (`120 req / 60s`), Helmet security headers, strict CORS (`http://localhost:5173`), Open-Meteo caching (`15`-minute freshness TTL with automatic `STALE_FALLBACK` if offline), full CRUD, JSON/CSV/PDF exports (`PDFKit`), and authenticated internal proxying (`X-Internal-Token` when configured) to Python FastAPI.
   - **ML & AI Service (`ml-service/`, port `8000`):** Python `3.12.3` (`64`-bit `.venv`), FastAPI + Uvicorn, Open-Meteo Python SDK (`openmeteo-requests` + `requests-cache` + `retry-requests` cached in `ml-service/.cache/openmeteo_sdk_cache.sqlite`), scikit-learn / XGBoost / HistGradientBoosting / Isolation Forest artifacts (`models/`), and server-side Google Gemini (`gemini-2.5-flash` via `x-goog-api-key` header) with parallelized tool calls and deterministic fallback.

---

## 3. Feature-by-Feature Demo Walkthrough & Key Technical Explanations

### A. Overview Dashboard (`/`) & Weather Podcast Audio Briefing
- Displays real-time Open-Meteo conditions, 24h hourly curves, 5-day summary, US AQI, Leaflet OpenStreetMap marker, anomaly alert summary, ClimateCast ML 24h statistical forecast (with transparent distinction from Open-Meteo NWP), and an **AI Weather Insight** card.
- **New Weather Podcast Audio Briefing Player (`BriefingAudioPlayer`):**
  - Uses native browser Web Speech Synthesis (`window.speechSynthesis`) to play the grounded Gemini weather briefing aloud with **Play/Pause/Stop**, speed controls (`0.9x`, `1.0x`, `1.2x`), and a one-click **Script (.txt)** transcript download — runs cleanly offline with zero external audio keys required.
- **Geolocation Recovery UX (`LocationSearchBar`):**
  - If browser site permission or Windows Location Services denies geolocation (`code === 1`), displays actionable guidance rather than bypassing OS/browser permissions, with **Search a city instead** and **Retry geolocation** actions.
- **Disambiguation (`Search "Hyderabad"`):**
  - Shows why ambiguous queries present all distinct country matches (`Hyderabad, Telangana, India` vs `Hyderabad, Sindh, Pakistan`) instead of guessing silently.

### B. Live Weather (`/live-weather`), 5-Day Forecast (`/forecast`), Air Quality (`/air-quality`), Historical (`/historical`)
- Powered by live Open-Meteo (`forecast`, `air-quality`, and ERA5 `archive`) backed by SQLite `ApiCacheEntry`.
- **Caching Strategy (`cacheManager.ts`):** `15`-minute (`900s`) TTL (`HIT` vs `MISS` vs `REFRESHED`); if upstream internet drops or fails tomorrow, SQLite serves previously downloaded entries transparently via `STALE_FALLBACK` with explicit stale-cache timestamps.
- **Air Quality Honesty:** Pollutants absent from upstream feeds render as `Unavailable` (never `0`).
- **Location Media Card (`/live-weather`):** Transparently notes when `YOUTUBE_API_KEY` is unset rather than mocking fake videos, and links directly to the Audio Weather Podcast Briefing on AI Assistant.

### C. ML Forecasting (`/ml-forecast`) — Scientific Rigor Points to Highlight
- **Data Foundation (`GlobalWeatherRepository.csv`):** Audited `170,928` raw rows (`2024-05-16` through `2026-10-13`). Cleaned into `166,996` eligible rows (`198` eligible cities meeting `>=180` unique days, `>=75%` temporal coverage, and `20–28h` observation intervals) stored separately without altering raw CSV.
- **Leakage Prevention & Temporal Splits:** Chronological splits (`Train` -> `Val` -> `Held-out Test`) with a strict **`48`-hour purge gap**, `43` causal features (`lag1/2/3`, backward `3d/7d` rolling stats, cyclical time encodings), and zero future-target leakage.
- **Why `1h` and `6h` Horizons Return `422 UNSUPPORTED_HORIZON`:**
  - `98.91%` of consecutive snapshot pairs are `20–28h` apart (`<0.01%` at `1h`, `~0.11%` at `6h`). Rejecting `1h`/`6h` honors data reality instead of fabricating synthetic sub-daily predictions.
- **Why Unseen Coordinates Like Vijayawada (`16.50745, 80.6466`) Return `422 UNSUPPORTED_LOCATION`:**
  - Models require a `<=100 km` match to one of the `198` training repository cities (in India, `India / New Delhi`; nearby `Sri Lanka / Colombo` is `1068.3 km` away). `MlForecastPage` renders an **Eligibility Scope Notice** with one-click switching to verified eligible cities (`New Delhi`, `Colombo`, `London`, `Tokyo`) and a link to global Open-Meteo 5-day NWP forecasts.
- **Verified Evaluation Results (`models/model_card.json`, seed `42`, held-out test `n = 24,087`):**
  - `temperature_celsius`: `xgboost` — Test RMSE `2.2991 °C`, MAE `1.4776 °C`, R² `0.8935` (beats Persistence `2.4867 °C`).
  - `feels_like_celsius`: Honest fallback to `persistence_baseline` (Test RMSE `3.4922 °C`, MAE `2.1388 °C`) because candidate ML trees did not simultaneously beat Persistence on both Test RMSE and Test MAE.
  - `humidity`: `xgboost` — Test RMSE `10.0489 %`, MAE `7.2114 %`, R² `0.7764`.
  - `wind_kph`: `xgboost` — Test RMSE `5.2767 km/h`, MAE `3.6532 km/h`, R² `0.5820`.
  - `precip_mm`: `hist_gradient_boosting` — Test RMSE `0.8379 mm`, MAE `0.1829 mm`, R² `0.0345` (zero-inflated rain limits R² despite beating Persistence `1.1382 mm`).
- **Live SDK Origin Toggle:** Checking `use_live_sdk_origin` runs inference using live Open-Meteo Python SDK observations cached in `ml-service/.cache/openmeteo_sdk_cache.sqlite`.

### D. Anomaly Detection (`/anomalies`) & Climate Analytics (`/analytics`)
- **Three Strict Anomaly Categories (Never Conflating Sensor Bugs with Real Weather):**
  1. `data_quality_error`: `9` raw rows (e.g., `-9999.0` sentinel pollutants, `2963.2 km/h` Bujumbura wind glitch, `3000+ mb` pressure errors, `79.3 °C` Suva temperature error).
  2. `potentially_unusual_meteorological_event`: `1,991` physically plausible extreme rows (`1,702` hazardous `PM2.5 >= 150.5`, `268` extreme temps, `10` high-altitude pressure readings such as `771.0 mb` in Addis Ababa preserved rather than mislabeled corrupted).
  3. `statistical_anomaly`: `2,931` causal trailing 14-day MAD Z-score temperature anomalies (`|Z| >= 4.0`) + `1,333` multivariate `IsolationForest` anomalies across `166,996` cleaned rows.
- **Climate Analytics (`/analytics`):** Shows observed ~2.4-year dataset summaries, explicitly states it does **not** prove long-term climate change, and provides quick-scope city preset buttons (`Global (All 198 Cities)`, `New Delhi`, `London`, `Tokyo`, `Colombo`).

### E. Gemini AI Weather Assistant (`/assistant`)
- **Model & Security:** `gemini-2.5-flash` via server-side Google Gemini `v1beta` REST API (`x-goog-api-key` header) with tool execution parallelized (`asyncio.gather`) and hardened timeouts (`65s` backend / `75s` frontend).
- **Grounded Function Calling:** Gemini invokes real backend tools (`search_locations`, `get_current_weather`, `get_five_day_forecast`, `get_historical_weather`, `get_air_quality`, `compare_weather_between_locations`, `get_verified_ml_forecasts`, `get_weather_analytics_trends`, `get_anomaly_insights`).
- **Podcast Support:** Includes a one-click Morning Weather Podcast suggested prompt plus playback and `.txt` transcript download on every assistant response.

### F. Saved Locations (`/locations`), Export Center (`/exports`), Settings (`/settings`)
- Full SQLite CRUD with coordinate deduplication, city comparison charts/maps, valid downloadable JSON / CSV / PDF exports (`PDFKit`), and dark/light theme & unit preferences (`°C`/`°F`, `km/h`/`mph`, `mm`/`in`).

---

## 4. Pre-Warmed Offline/Fast Data Ready (`2026-12-10` Latest Refresh)

- **SQLite (`backend/prisma/dev.db`):** Refreshed on `2026-12-10` with live Open-Meteo weather (`09:15 IST`), 5-day forecasts, air quality, ERA5 historical reanalysis up through `2026-12-08`, geocoding candidates, map previews, ML prediction logs, and saved Gemini Weather Podcast Briefings:
  - `location: 13`, `weatherRecord: 39`, `forecastSnapshot: 65`, `apiCacheEntry: 87`, `aiConversation: 9`, `aiMessage: 23`, `mlPredictionLog: 42`, `appPreference: 1`, `weatherQueryHistory: 203`.
- **Open-Meteo Python SDK Cache (`ml-service/.cache/openmeteo_sdk_cache.sqlite`):** Warmed across `New Delhi` (`20.458 °C` 24h SDK forecast), `Colombo` (`26.133 °C`), `London` (`11.147 °C`), and `Tokyo` (`11.636 °C`).
- **Latest Verification Results After Final Edits:**
  - `ml-service pytest -v`: **23 passed, 0 failed**.
  - `backend npm run typecheck && npm run build && npm test`: **22 passed, 0 failed** (`10` files).
  - `frontend npm run typecheck && npm run build && npm test`: **8 passed, 0 failed** (`2` files, `2952` modules built).
  - Live JSON/CSV/PDF exports across all `7` scopes verified (`200`, valid `%PDF-`), secret scan clean (`46` files scanned, `0` leaks), and all three local servers (`http://localhost:5173`, `http://localhost:4000`, `http://127.0.0.1:8000`) running healthy now.
