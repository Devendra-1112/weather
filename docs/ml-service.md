# ClimateCast AI — AI & ML Service (`ml-service/`) Documentation

**Runtime Requirement:** Python `3.12` (64-bit) virtual environment inside `ml-service/.venv/` (verified `Python 3.12.3 64bit`). Do **not** use 32-bit system Python.

---

## 1. Directory Layout

```
ml-service/
├── app/
│   ├── main.py                # FastAPI entrypoint
│   ├── config.py              # Pydantic settings (Gemini, Open-Meteo TTL, paths)
│   ├── ai/
│   │   ├── llm_provider.py    # Configurable provider abstraction
│   │   ├── gemini_client.py   # Gemini REST v1beta client (x-goog-api-key header)
│   │   ├── tools.py           # 11 function declarations + WeatherToolExecutor
│   │   └── orchestrator.py    # Intent routing + Gemini/fallback tool loop
│   ├── ml/
│   │   ├── profiler.py        # Phase 2 read-only CSV profiler
│   │   ├── cleaner.py         # Phase 5 deterministic cleaner -> data/processed/
│   │   ├── features.py        # Causal lags, rolling features, 48h-purged splits
│   │   ├── baselines.py       # CityMonthMeanBaseline (import-safe serialization)
│   │   ├── trainer.py         # Chronological trainer + ARIMA benchmark + model_card.json
│   │   ├── anomaly.py         # Physical rules, 14d MAD Z-score, Isolation Forest
│   │   ├── analytics.py       # Historical trends, correlations & city comparisons
│   │   └── inference.py       # ModelRegistry & live Open-Meteo SDK origin prediction
│   ├── routers/               # health.py, ai.py, ml.py
│   ├── schemas/               # ai.py, ml.py
│   └── weather_sdk/           # openmeteo_requests + requests_cache (900s TTL) + retries
└── tests/                     # 22 unit/integration tests across 6 test modules
```

---

## 2. Dataset & ML CLI Workflows

All commands run from `ml-service/` using `.venv\Scripts\python.exe`:

1. **Profile Raw Kaggle Dataset (Read-Only):**
   ```powershell
   .\.venv\Scripts\python.exe -m app.ml.profiler
   ```
2. **Clean Dataset & Compute Horizon Feasibility (`data/processed/global_weather_cleaned_v1.csv`):**
   ```powershell
   .\.venv\Scripts\python.exe -m app.ml.cleaner
   ```
3. **Train, Benchmark & Serialize 24h Models + `models/model_card.json`:**
   ```powershell
   .\.venv\Scripts\python.exe -m app.ml.trainer
   ```
4. **Fit Isolation Forest & Generate `reports/anomaly_summary.json`:**
   ```powershell
   .\.venv\Scripts\python.exe -m app.ml.anomaly
   ```

---

## 3. Forecasting Models & Measured Results (`model_card.json`, Seed `42`)

Trained chronologically (`116,020–116,022` train / `24,656–24,658` val / `24,087` test rows) with `48.0`-hour purge gaps across `198` eligible cities:

| Target (`24h`) | Selected Model | Beats All Baselines? | Test MAE | Test RMSE | Test R² | Notes |
| :--- | :--- | :---: | ---: | ---: | ---: | :--- |
| `temperature_celsius` | `xgboost` | Yes | `1.4776` | `2.2991` | `0.8935` | Persistence Test RMSE=`2.4867`; univariate `ARIMA(1,1,1)` 3-city sample trailed persistence |
| `feels_like_celsius` | `persistence_baseline` | No | `2.1388` | `3.4922` | `0.8479` | Top validation ML (`hist_gradient_boosting` Val RMSE=`2.8431`) beat Persistence Test RMSE (`3.2502`) but trailed Test MAE (`2.1730` vs `2.1388`), triggering honest fallback |
| `humidity` | `xgboost` | Yes | `7.2114` | `10.0489` | `0.7764` | Persistence Test RMSE=`11.6720`; `xgboost` MAPE=`14.0387%` |
| `wind_kph` | `xgboost` | Yes | `3.6532` | `5.2767` | `0.5820` | Persistence Test RMSE=`6.3598` |
| `precip_mm` | `hist_gradient_boosting` | Yes | `0.1829` | `0.8379` | `0.0345` | Zero-inflated (`MedAE=0.0624`); beats Persistence RMSE (`1.1382`) |

Unsupported horizons (`1h`, `6h`) are rejected (`422 UNSUPPORTED_HORIZON`) because `<0.01%` (`4` pairs) and `~0.11%` (`195` pairs) of consecutive snapshots fall at `<=1.5h` and `5–7h` intervals vs `98.91%` (`168,782` pairs) at `20–28h`.

---

## 4. Anomaly Detection Architecture (`anomaly.py`)

* **`data_quality_error` (`9` raw rows):** Sentinels `-9999.0` (CO, SO2), negative PM10 (`-1848.15`, `-998.15`), extreme bounds (`79.3 °C`, `2963.2 km/h`, `3000–3006 mb`).
* **`potentially_unusual_meteorological_event` (`1,991` raw rows):** Severe PM2.5 `>=150.5 µg/m³` (`1,702`), extreme temps `45–60 °C` or `-90 to -20 °C` (`268`), high-altitude unreduced pressure `500–850 mb` (`10`), storm wind `80–450 km/h` (`6`), heavy precipitation `>=30 mm` (`5`).
* **`statistical_anomaly`:** Trailing `14`-day causal per-city MAD Z-score (`|Z| >= 4.0`, `2,931` temp anomalies) and 7-feature multivariate `IsolationForest(contamination=0.01)` (`1,333` anomalies on `166,996` cleaned eligible rows).

---

## 5. Gemini AI Orchestrator & Tools (`app/ai/`)

`WeatherAiOrchestrator` supports both live Google Gemini (`gemini-2.5-flash`, key in `ml-service/.env` sent via `x-goog-api-key`) and zero-key deterministic grounded execution. Registered Phase 4 & 5 tools include:
* `search_locations`, `get_current_weather`, `get_five_day_forecast`, `get_historical_weather`, `get_air_quality`, `compare_weather_between_locations`
* `get_verified_ml_forecasts`, `get_ml_evaluation_metrics`, `explain_weather_anomaly`, `get_historical_weather_trends`, `compare_historical_and_predicted_weather`
