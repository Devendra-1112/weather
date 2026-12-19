# ClimateCast AI — Phase 5 Data Quality & Preparation Report

**Cleaning Version:** `v1.0.0`  
**Generated:** `2026-12-07T05:37:20.453760+00:00`  
**Raw Input:** [GlobalWeatherRepository.csv](file:///c:/Users/HP/OneDrive/Desktop/PM%20Accelerator/data/raw/GlobalWeatherRepository.csv) (`45,066,643` bytes, unmodified)  
**Raw SHA-256 Verified:** `be39946635a451996421eaaacfba0d0b5727c6a599f3a57566f79ec2ac8ecb56`  
**Cleaned Output:** [global_weather_cleaned_v1.csv](file:///c:/Users/HP/OneDrive/Desktop/PM%20Accelerator/data/processed/global_weather_cleaned_v1.csv)  
**Cleaned SHA-256:** `e67e87b00ed4273abbab596e2006e52f7ef83daca55f6ef3baeda4fec970d728`  
**Cleaning Manifest:** [cleaning_manifest_v1.json](file:///c:/Users/HP/OneDrive/Desktop/PM%20Accelerator/data/processed/cleaning_manifest_v1.json)  
**Pipeline Module:** [cleaner.py](file:///c:/Users/HP/OneDrive/Desktop/PM%20Accelerator/ml-service/app/ml/cleaner.py)

---

## 1. Input & Output Dimensions

| Metric | Raw Dataset | Cleaned Dataset (`v1.0.0`) |
| :--- | ---: | ---: |
| Rows | `170,928` | `170,927` |
| Columns | `41` | `43` persisted CSV columns (`44` in memory prior to dropping temporary helper `local_dt`) |
| Invalid / Unparseable Timestamps Dropped | — | `0` |
| Exact Row Duplicates | `0` | `0` |
| Business-Key `(country, location_name, last_updated_epoch)` Duplicates Removed | `1` (`Thailand / Nan` at `2026-02-20 14:00`) | `0` remaining (`1` removed) |
| Total Cities (`country / location_name`) | `286` | `286` (`198` eligible, `88` excluded from ML training) |
| Eligible Rows for Forecasting | — | `166,996` (`97.70%` of cleaned rows) |

Note on column pruning: Six redundant imperial duplicate columns (`temperature_fahrenheit`, `wind_mph`, `gust_mph`, `pressure_in`, `precip_in`, `visibility_miles`) were dropped (`cleaner.py` `IMPERIAL_DUPLICATE_COLUMNS`). `feels_like_fahrenheit` remained in the CSV table, though it is strictly excluded from `ALL_MODEL_FEATURES` in [features.py](file:///c:/Users/HP/OneDrive/Desktop/PM%20Accelerator/ml-service/app/ml/features.py). Added deterministic metadata/feature columns include `timestamp_utc`, `city_id`, `canonical_latitude`, `canonical_longitude`, `daylight_minutes`, `local_date`, `prev_obs_gap_hours`, and `is_eligible_city`.

---

## 2. Timestamp, Timezone, and Spatial Identity Validation

* **UTC vs Local Snapshot Alignment:** Earlier dataset profiling verified `170,928` rows matched `last_updated` against `last_updated_epoch` + `timezone` within `1` minute (`0` mismatches, `0` invalid timezones, span `2024-05-16T08:45:00+00:00` to `2026-10-13T05:45:00+00:00`).
* **Coordinate Drift Remediation:** Because `203` cities exhibited minor coordinate changes in the raw CSV (predominantly 2–4 decimal rounding noise across snapshot releases, plus a relocation shift in `Niger / Niamey`), `cleaner.py` establishes stable per-city coordinates (`canonical_latitude`, `canonical_longitude`) using the per-`city_id` median while keying series cleanly on `city_id = country / location_name`.
* **Diurnal Snapshot Drift:** Consecutive observations within a city frequently occur at shifted local hours (profiling established a median of `11.0` distinct local snapshot hours per city). Rather than fabricating synthetic hourly interpolation rows, `cleaner.py` computes exact elapsed interval (`prev_obs_gap_hours`) and [features.py](file:///c:/Users/HP/OneDrive/Desktop/PM%20Accelerator/ml-service/app/ml/features.py) encodes both origin hour (`origin_sin_hour`, `origin_cos_hour`) and target local hour (`target_sin_hour`, `target_cos_hour`).

---

## 3. Sentinel Values & Physically Implausible Measurements (Nullified, Never Fabricated)

All physically impossible sensor/encoding errors were converted to `NaN` (`null` in downstream summaries) rather than imputed globally or interpolated across gaps:

| Quality Rule | Condition Nullified | Rows Nullified | Confirmed Examples in Raw Audit |
| :--- | :--- | ---: | :--- |
| `negative_co_sentinel` | `air_quality_Carbon_Monoxide < 0` | `1` | `Antigua and Barbuda / Saint John's` (`2024-06-11 10:00`, `CO = -9999.0`) |
| `negative_so2_sentinel` | `air_quality_Sulphur_dioxide < 0` | `1` | `Kiribati / Tarawa` (`2024-07-17 00:45`, `SO2 = -9999.0`) |
| `negative_pm10_error` | `air_quality_PM10 < 0` | `2` | `Saudi Arabia / Riyadh` (`-1848.15` on `2025-02-25`, `-998.15` on `2026-01-25`) |
| `negative_pm2_5_error` | `air_quality_PM2.5 < 0` | `0` | None |
| `implausible_temperature_c` | `< -90.0` or `> 60.0` °C | `1` | `Fiji Islands / Suva` (`2026-04-24 18:30`, `79.3 °C`) |
| `implausible_feels_like_c` | `< -105.0` or `> 75.0` °C | `1` | Accompanied `Suva` `79.3 °C` outlier |
| `implausible_pressure_mb` | `< 500.0` or `> 1090.0` mb | `2` | `Honduras / Tegucigalpa` (`3006.0 mb`), `Iran / Tehran` (`3000.0 mb`) |
| `implausible_wind_kph` | `< 0.0` or `> 450.0` km/h | `1` | `Burundi / Bujumbura` (`2024-06-23 15:45`, `2963.2 km/h`) |
| `implausible_gust_kph` | `< 0.0` or `> 450.0` km/h | `1` | `Burundi / Bujumbura` (`2024-06-23 15:45`, `2970.4 km/h`) |
| `implausible_humidity` | `< 0` or `> 100` % | `0` | None |
| `negative_precip_mm` | `< 0.0` mm | `0` | None |
| `negative_uv_index` | `< 0.0` | `0` | None |

**Preserved Extreme Real Values:** Station-pressure readings between `771.0 mb` and `849.0 mb` (observed in high-elevation cities such as `Ethiopia / Addis Ababa` at ~2,355 m elevation) and genuine severe pollution (`PM2.5 >= 150.5 µg/m³`) were deliberately preserved as valid meteorological observations and flagged cleanly via [anomaly.py](file:///c:/Users/HP/OneDrive/Desktop/PM%20Accelerator/ml-service/app/ml/anomaly.py).

---

## 4. Forecasting Eligibility & Horizon Feasibility Assessment

### City Eligibility Rules (`cleaner.py`)
A city is marked `is_eligible_city = True` only if all three empirical thresholds hold:
1. `unique_local_dates >= 180`
2. `coverage_ratio >= 0.75` (`unique_local_dates / calendar_span_days`)
3. `20.0 <= median_interval_hours <= 28.0`

* **Eligible Cities:** `198 / 286` (`166,996` rows)
* **Excluded Cities:** `88 / 286` (`3,931` rows — e.g., `Belgica / Bern`, `China / Beijing Shi`, `Inde / New Delhi`, and other localized-name single-snapshot entries from `2024-07-13` with `observation_count = 1`)

### Consecutive Pair Sampling Interval Audit (`170,641` consecutive pairs)

| Sampling Interval Bin | Consecutive Pair Count | Share of Pairs | Forecasting Verdict |
| :--- | ---: | ---: | :--- |
| `<= 1.5` hours (`1h` horizon) | `4` | `< 0.01%` | **REJECTED (`422 UNSUPPORTED_HORIZON`)** |
| `5.0 – 7.0` hours (`6h` horizon) | `195` | `~0.11%` | **REJECTED (`422 UNSUPPORTED_HORIZON`)** |
| `20.0 – 28.0` hours (`24h` horizon) | `168,782` | `98.91%` | **SUPPORTED** |
| `> 28.0` hours (multi-day gaps) | `1,660` | `0.97%` | Masked at lag & supervision boundaries (never interpolated) |

---

## 5. Data Leakage Safeguards

All four leakage safeguards are tested automatically in [test_ml_leakage.py](file:///c:/Users/HP/OneDrive/Desktop/PM%20Accelerator/ml-service/tests/test_ml_leakage.py):
1. **Strict Origin Shifting (`X_t -> y_{t+24h}`):** Same-timestamp target proxies and all imperial duplicates are excluded from predictor features.
2. **Gap-Aware Lag Construction:** `lag1` is populated only when `20.0 <= dt <= 28.0` hours; `lag2` requires `42–54h`; `lag3` requires `64–80h`, preventing multi-day gaps from Masquerading as 1-day differences.
3. **Chronological Splitting with >=48h Purge Gaps:** Dataset partitions strictly chronologically (`~70%` train / `~15%` val / `~15%` test) with `gap_hours_train_val = 48.0` and `gap_hours_val_test = 48.0` between `max(target_epoch)` of the prior split and `min(origin_epoch)` of the subsequent split.
4. **Train-Only Preprocessing:** `SimpleImputer` and `StandardScaler` fit strictly inside `sklearn.pipeline.Pipeline` on `X_train` only.
