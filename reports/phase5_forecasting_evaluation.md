# ClimateCast AI — Phase 5 Forecasting Evaluation Report

**Model Version:** `v1.0.0`  
**Training Completed (UTC):** `2026-12-07T05:53:28.612867+00:00`  
**Random Seed:** `42`  
**Evaluation Catalog:** [model_card.json](file:///c:/Users/HP/OneDrive/Desktop/PM%20Accelerator/models/model_card.json)  
**Training Module:** [trainer.py](file:///c:/Users/HP/OneDrive/Desktop/PM%20Accelerator/ml-service/app/ml/trainer.py) | **Feature Module:** [features.py](file:///c:/Users/HP/OneDrive/Desktop/PM%20Accelerator/ml-service/app/ml/features.py)

---

## 1. Horizon Scope & Honest Rejection of Unsupported Horizons

Empirical timestamp-gap auditing (`170,641` consecutive pairs across `286` cities) established that the repository is a **once-daily snapshot series** (`98.91%` of consecutive pairs are `20–28h` apart; `24.0h` median interval). Accordingly:
* **`24h` horizon (`20.0–28.0h` paired observations):** **Supported** across `198` eligible cities (`186` cities with >=5 held-out test samples).
* **`1h` horizon (`4` pairs, `<0.01%`) & `6h` horizon (`195` pairs, `~0.11%`):** **Rejected (`422 UNSUPPORTED_HORIZON`)** rather than fabricating synthetic hourly interpolations.

---

## 2. Leakage-Free Chronological Split & Feature Set

Across all five supported weather targets, supervised `(X_t -> y_{t+24h})` pairs were partitioned chronologically with a strict **`48.0`-hour purge gap** between `max(target_epoch)` and subsequent `min(origin_epoch)`:
* **Train Split:** `116,022` rows (`116,020` for `wind_kph` after nullifying the 2 Bujumbura wind/gust rows; `2024-05-16T14:00:00+00:00` to `2026-01-15T07:15:00+00:00`)
* **Validation Split:** `24,656`–`24,658` rows (`2026-01-17T07:15:00+00:00` to `2026-06-03T06:00:00+00:00`)
* **Held-Out Test Split:** `24,087` rows (`2026-06-05T06:00:00+00:00` to `2026-10-13T05:45:00+00:00`)
* **Predictor Features (`43` total):** `13` current origin weather/air-quality variables, `8` gap-masked lag features (`lag1_*`, `lag2_*`, `lag3_*`), `3` 1-day differences, `7` causal backward rolling statistics (`3d`, `7d`), cyclical calendar/diurnal encodings for origin and deterministic target timestamp, lead hours, and stabilized canonical coordinates.

---

## 3. Baseline-First Selection Policy & Summary Across Targets

Candidate ML models (`ridge_regression`, `hist_gradient_boosting`, `random_forest`, `xgboost`) were ranked by **Validation RMSE**, and the top validation candidate was promoted over baselines **only if** it improved on **both** `Test RMSE` and `Test MAE` relative to the best baseline (`min(persistence_baseline, city_month_mean_baseline)`). MAPE is intentionally reported only for `humidity` (never on temperature near 0°C or precipitation containing zeros).

| Target (`24h`) | Selected Model | Beats All Baselines? | Best Baseline Test RMSE / MAE | Selected Test MAE | Selected Test RMSE | Selected Test R² | 90% Residual Band (`val q05..q95`) |
| :--- | :--- | :--- | :---: | ---: | ---: | ---: | :---: |
| `temperature_celsius` | `xgboost` | **Yes** | `2.4867` / `1.5097` (Persistence) | `1.4776` °C | `2.2991` °C | `0.8935` | `[-3.8053, +3.3625]` °C |
| `feels_like_celsius` | `persistence_baseline` | **No** (Honest fallback) | `3.4922` / `2.1388` (Persistence) | `2.1388` °C | `3.4922` °C | `0.8479` | `[-5.3000, +5.0000]` °C |
| `humidity` | `xgboost` | **Yes** | `11.6720` / `7.9317` (Persistence) | `7.2114` % | `10.0489` % | `0.7764` | `[-17.8372, +16.6690]` % |
| `wind_kph` | `xgboost` | **Yes** | `6.3598` / `4.0930` (Persistence) | `3.6532` km/h | `5.2767` km/h | `0.5820` | `[-8.1348, +9.3283]` km/h |
| `precip_mm` | `hist_gradient_boosting` | **Yes** | `0.8447` / `0.1929` (CityMonthMean) | `0.1829` mm | `0.8379` mm | `0.0345` | `[-0.2755, +0.3554]` mm |

### Key Analytical Findings
1. **Why `feels_like_celsius` Triggered Honest Fallback:** `hist_gradient_boosting` achieved the lowest Validation RMSE (`2.8431` vs Persistence `3.2021`) and beat Persistence Test RMSE (`3.2502` vs `3.4922`), **but** had slightly higher Test MAE (`2.1730` vs Persistence `2.1388`). Enforcing strict dual-metric dominance prevented silent promotion of a model that lost on MAE; notably `ridge_regression` achieved both `RMSE=3.1674` and `MAE=2.1110` on test despite slightly higher validation RMSE (`2.8920`), highlighting strong linear persistence under heat-index/wind-chill summer-test regimes.
2. **Precipitation Zero-Inflation (`precip_mm`):** Precipitation is heavily right-skewed (`MedAE = 0.0624 mm`, overall `R² = 0.0345`), yet `hist_gradient_boosting` cut Test RMSE by `26.4%` compared with naive Persistence (`0.8379` vs `1.1382 mm`).

---

## 4. Full Validation & Test Comparison by Model

### A. `temperature_celsius` (`n_val=24,656`, `n_test=24,087`)

| Model | Val MAE | Val RMSE | Val R² | Test MAE | Test RMSE | Test MedAE | Test R² |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `persistence_baseline` | `1.7025` | `2.5074` | `0.9372` | `1.5097` | `2.4867` | `0.9000` | `0.8754` |
| `city_month_mean_baseline` | `3.6097` | `4.7232` | `0.7771` | `3.6595` | `4.8672` | `2.7966` | `0.5228` |
| `ridge_regression` | `1.5872` | `2.2593` | `0.9490` | `1.4383` | `2.2595` | `0.9548` | `0.8972` |
| `hist_gradient_boosting` | `1.5618` | `2.2440` | `0.9497` | `1.4830` | `2.3004` | `0.9975` | `0.8934` |
| `random_forest` | `1.5810` | `2.2724` | `0.9484` | `1.4643` | `2.3071` | `0.9624` | `0.8928` |
| `xgboost` *(Selected)* | `1.5615` | `2.2438` | `0.9497` | `1.4776` | `2.2991` | `0.9991` | `0.8935` |

Top `xgboost` feature importances (`temperature_celsius`): `feels_like_celsius` (`0.51644`), `roll3_mean_temp` (`0.20908`), `temperature_celsius` (`0.15638`), `roll7_mean_temp` (`0.08750`), `daylight_minutes` (`0.00144`).

#### Univariate `ARIMA(1,1,1)` Sample Comparison vs Persistence (`temperature_celsius`, `130` test steps per city)
| City | ARIMA(1,1,1) MAE / RMSE / R² | Persistence Same Window MAE / RMSE / R² | Outcome |
| :--- | :---: | :---: | :--- |
| `Albania / Tirana` | `1.8666` / `2.8672` / `0.5324` | `1.6992` / `2.4850` / `0.6488` | Persistence outperforms univariate ARIMA |
| `Algeria / Algiers` | `1.8552` / `2.9565` / `0.1182` | `1.5969` / `2.7506` / `0.2367` | Persistence outperforms univariate ARIMA |
| `Andorra / Andorra La Vella` | `2.0876` / `3.0457` / `0.2492` | `2.0931` / `2.8851` / `0.3263` | Persistence outperforms univariate ARIMA |

*Insight:* Univariate ARIMA ignores cross-variable physics (humidity, pressure tendencies, daylight, diurnal hour shifts) and suffers from irregular local snapshot hours; multivariate cross-city models consistently outperform it.

---

### B. `feels_like_celsius` (`n_val=24,656`, `n_test=24,087`)
| Model | Val MAE | Val RMSE | Val R² | Test MAE | Test RMSE | Test R² |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: |
| `persistence_baseline` *(Selected)* | `2.1879` | `3.2021` | `0.9305` | `2.1388` | `3.4922` | `0.8479` |
| `city_month_mean_baseline` | `4.2504` | `5.4892` | `0.7959` | `5.1350` | `6.6203` | `0.4534` |
| `ridge_regression` | `2.0609` | `2.8920` | `0.9433` | `2.1110` | `3.1674` | `0.8749` |
| `hist_gradient_boosting` *(Best Val)* | `2.0111` | `2.8431` | `0.9452` | `2.1730` | `3.2502` | `0.8683` |
| `random_forest` | `2.0325` | `2.8771` | `0.9439` | `2.2127` | `3.3472` | `0.8603` |
| `xgboost` | `2.0138` | `2.8464` | `0.9451` | `2.1883` | `3.2767` | `0.8661` |

### C. `humidity` (`n_val=24,658`, `n_test=24,087`, MAPE reported safely since `humidity >= 1%`)
| Model | Val RMSE | Val MAPE % | Test MAE | Test RMSE | Test R² | Test MAPE % |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: |
| `persistence_baseline` | `12.6667` | `15.3158%` | `7.9317` | `11.6720` | `0.6983` | `14.0816%` |
| `city_month_mean_baseline` | `17.6694` | `22.2792%` | `12.6394` | `16.7917` | `0.3757` | `21.3426%` |
| `ridge_regression` | `10.9476` | `15.2303%` | `7.3482` | `10.2292` | `0.7683` | `13.9234%` |
| `hist_gradient_boosting` | `10.8025` | `14.7803%` | `7.1961` | `10.0570` | `0.7760` | `13.7901%` |
| `random_forest` | `10.9271` | `14.7880%` | `7.2082` | `10.1103` | `0.7737` | `13.5894%` |
| `xgboost` *(Selected)* | `10.8013` | `14.9542%` | `7.2114` | `10.0489` | `0.7764` | `14.0387%` |

Top `xgboost` features (`humidity`): `humidity` (`0.56170`), `roll7_mean_humidity` (`0.17357`), `lag1_humidity` (`0.12684`), `target_sin_hour` (`0.00713`), `uv_index` (`0.00672`).

### D. `wind_kph` (`n_val=24,658`, `n_test=24,087`)
| Model | Val MAE | Val RMSE | Val R² | Test MAE | Test RMSE | Test R² |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: |
| `persistence_baseline` | `4.3433` | `6.5756` | `0.3438` | `4.0930` | `6.3598` | `0.3928` |
| `city_month_mean_baseline` | `4.9421` | `6.6078` | `0.3373` | `5.2806` | `6.9122` | `0.2827` |
| `ridge_regression` | `3.9531` | `5.5768` | `0.5280` | `3.7169` | `5.4034` | `0.5617` |
| `hist_gradient_boosting` | `3.8405` | `5.4545` | `0.5485` | `3.6615` | `5.2835` | `0.5809` |
| `random_forest` | `3.8666` | `5.5031` | `0.5404` | `3.6570` | `5.3071` | `0.5772` |
| `xgboost` *(Selected)* | `3.8277` | `5.4476` | `0.5496` | `3.6532` | `5.2767` | `0.5820` |

Top `xgboost` features (`wind_kph`): `wind_kph` (`0.29933`), `roll7_mean_wind_kph` (`0.23283`), `gust_kph` (`0.06136`), `abs_latitude` (`0.02159`), `canonical_latitude` (`0.01749`).

### E. `precip_mm` (`n_val=24,658`, `n_test=24,087`)
| Model | Val MAE | Val RMSE | Val R² | Test MAE | Test RMSE | Test R² |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: |
| `persistence_baseline` | `0.1513` | `0.5868` | `-0.7109` | `0.1954` | `1.1382` | `-0.7815` |
| `city_month_mean_baseline` | `0.1623` | `0.4502` | `-0.0071` | `0.1929` | `0.8447` | `0.0187` |
| `ridge_regression` | `0.1583` | `0.4348` | `0.0603` | `0.1849` | `0.8338` | `0.0440` |
| `hist_gradient_boosting` *(Selected)* | `0.1526` | `0.4316` | `0.0743` | `0.1829` | `0.8379` | `0.0345` |
| `random_forest` | `0.1527` | `0.4330` | `0.0682` | `0.1810` | `0.8358` | `0.0394` |
| `xgboost` | `0.1576` | `0.4325` | `0.0705` | `0.1870` | `0.8413` | `0.0267` |

---

## 5. Climate-Zone / Per-City Performance Breakdown (`186` Test Cities Evaluated)

| Target | Lowest-Error (Predictable Maritime / Tropical / Arid) Cities | Highest-Error (Continental / Monsoon / Coastal Storm) Cities |
| :--- | :--- | :--- |
| `temperature_celsius` | `Maldives / Dhidhdhoo` (`RMSE=0.4039`), `Saint Kitts and Nevis / Basseterre` (`0.4970`), `Kingstown` (`0.6335`) | `Mongolia / Ulaanbaatar` (`RMSE=4.5160`), `Kazakhstan / Astana` (`4.4596`), `Kyrghyzstan / Bishkek` (`4.1308`) |
| `feels_like_celsius` | `Maldives / Dhidhdhoo` (`RMSE=0.9985`), `Gabon / Libreville` (`1.1149`), `Venezuela / Caracas` (`1.1484`) | `North Korea / Pyongyang` (`RMSE=6.6008`), `Vietnam / Hanoi` (`6.1832`), `Senegal / Dakar` (`5.5793`) |
| `humidity` | `Peru / Lima` (`RMSE=2.2644`), `Maldives / Dhidhdhoo` (`2.7304`), `Gabon / Libreville` (`2.8420`) | `Bolivia / Sucre` (`RMSE=19.2105`), `South Africa / Pretoria` (`16.8512`), `Oman / Muscat` (`16.3211`) |
| `wind_kph` | `Rwanda / Kigali` (`RMSE=0.8937`), `Bangui` (`1.0169`), `Brazil / Brasilia` (`1.0327`) | `New Zealand / Wellington` (`RMSE=13.9623`), `Azerbaijan / Baku` (`12.4975`), `Sudan / Khartoum` (`8.8656`) |
| `precip_mm` | `Kuwait / Kuwait City` (`RMSE=0.0208`), `Zimbabwe / Harare` (`0.0254`), `Zambia / Lusaka` (`0.0263`) | `Bahamas / Nassau` (`RMSE=7.2730`), `Niger / Niamey` (`4.3640`), `Gambia / Banjul` (`2.6710`) |

---

## 6. Model Limitations & Separation from Numerical Weather Prediction

1. **Statistical Post-Processing vs NWP:** ClimateCast AI ML models are empirical statistical regressors fit on single-daily historical repository snapshots, suitable for short-range (`24h`) station statistical comparison—not physical atmospheric PDE simulation like Open-Meteo ECMWF/GFS/ICON feeds.
2. **Uncertainty Scope:** Empirical `90%` intervals (`val_q05..val_q95`) represent global validation residual quantiles and may under-cover sudden convective storms or continental cold snaps (`Ulaanbaatar`, `Nassau`).
3. **Training vs Live Origin Inputs:** Models support both latest verified repository snapshots (`origin_features_source="cleaned_dataset_latest_observation"`) and live Open-Meteo Python SDK current weather origin inputs (`use_live_sdk_origin=true`, verified returning `20.563 °C` for `New Delhi` from live SDK `16.25 °C`), while keeping repository air-quality context clearly distinct from live readings.
