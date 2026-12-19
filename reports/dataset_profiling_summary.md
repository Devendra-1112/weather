# Global Weather Repository — Dataset Profiling & `last_updated` Audit

Generated: `2026-12-06T18:21:08.968651+00:00`

## 1. File Integrity & Dimensions
- **File:** `GlobalWeatherRepository.csv`
- **Size:** `45,066,643` bytes (`42.9789 MB`)
- **SHA-256:** `be39946635a451996421eaaacfba0d0b5727c6a599f3a57566f79ec2ac8ecb56`
- **Rows:** `170,928`
- **Columns:** `41`

## 2. Geographic & Temporal Coverage
- **Unique Countries:** `211`
- **Unique Location Names:** `268`
- **Unique (Country, Location) Pairs:** `286`
- **Unique Coordinates:** `469`
- **Cities with Changing Coordinates:** `203`
- **UTC Range (`last_updated_epoch`):** `2024-05-16T08:45:00+00:00` to `2026-10-13T05:45:00+00:00` (`879` calendar days)
- **`last_updated` vs `last_updated_epoch` TZ Match:** `{'matched_within_1min': 170928, 'mismatched_over_1min': 0, 'invalid_timezone_rows': 0, 'median_abs_diff_minutes': 0.0}`

## 3. Missing Values & Duplicates
- **Total Missing Cells:** `0` (`0.0%`)
- **Exact Row Duplicates:** `0`
- **Duplicate `(country, location_name, last_updated_epoch)`:** `1`
- **Duplicate `(country, location_name, last_updated)`:** `1`

## 4. Per-City Observation Depth & Gaps
- **Profiled Cities:** `286`
- **Observations per City:** `{'min': 1, 'p10': 1.0, 'q1': 52.0, 'median': 875.0, 'mean': 597.65, 'q3': 877.0, 'p90': 878.0, 'max': 879}`
- **Depth Thresholds:** `{'ge_7_days': 239, 'ge_30_days': 227, 'ge_90_days': 210, 'ge_180_days': 204, 'ge_365_days': 197}`
- **Gap Statistics:** `{'cities_with_zero_missing_days': 42, 'cities_with_at_least_one_gap': 244, 'median_coverage_ratio': 0.9932, 'median_max_gap_days': 2.0, 'worst_max_gap_days': 708, 'median_interval_hours_across_cities': 24.0, 'median_unique_snapshot_hours_per_city': 11.0}`

## 5. Time-Series Forecasting Feasibility Verdict
- **Verdict:** **FEASIBLE_WITH_CONTIGUITY_AND_HOUR_CONTROLS**
- **Summary:** Genuine daily-scale per-city forecasting is feasible for well-covered cities (210/286 cities have >= 90 unique dates; median coverage ratio=0.9932), provided missing-day gaps and varying snapshot hours are handled explicitly without fabricating data.

### Caveats
- Only 42/286 cities have zero missing calendar days; classical ARIMA/SARIMAX cannot run blindly across unverified raw city series without gap handling or filtering to contiguous subsets.
- Median city observations span 11.0 distinct local snapshot hours, introducing diurnal temperature variance unless local hour-of-day is modeled.

## 6. Domain Sanity & Sensor Sentinel Checks
- `humidity_out_of_0_100`: `0` rows
- `negative_precip_mm`: `0` rows
- `negative_wind_kph`: `0` rows
- `extreme_wind_kph_over_450`: `1` rows
- `negative_uv_index`: `0` rows
- `extreme_pressure_mb_outside_850_1090`: `12` rows
- `extreme_temperature_c_outside_m90_60`: `1` rows
- `negative_co`: `1` rows
- `negative_so2`: `1` rows
- `negative_pm2_5`: `0` rows
- `negative_pm10`: `2` rows

## 7. Column Schema & Missingness

| Column | Dtype | Semantic Type | Missing % | Unique |
| --- | --- | --- | ---: | ---: |
| `country` | `str` | `text_or_time_string` | 0.0% | 211 |
| `location_name` | `str` | `text_or_time_string` | 0.0% | 268 |
| `latitude` | `float64` | `coordinate` | 0.0% | 422 |
| `longitude` | `float64` | `coordinate` | 0.0% | 428 |
| `timezone` | `str` | `text_or_time_string` | 0.0% | 201 |
| `last_updated_epoch` | `int64` | `timestamp` | 0.0% | 1575 |
| `last_updated` | `str` | `timestamp` | 0.0% | 28420 |
| `temperature_celsius` | `float64` | `numeric` | 0.0% | 709 |
| `temperature_fahrenheit` | `float64` | `numeric` | 0.0% | 1180 |
| `condition_text` | `str` | `text_or_time_string` | 0.0% | 58 |
| `wind_mph` | `float64` | `numeric` | 0.0% | 189 |
| `wind_kph` | `float64` | `numeric` | 0.0% | 189 |
| `wind_degree` | `int64` | `numeric` | 0.0% | 360 |
| `wind_direction` | `str` | `categorical` | 0.0% | 16 |
| `pressure_mb` | `float64` | `numeric` | 0.0% | 130 |
| `pressure_in` | `float64` | `numeric` | 0.0% | 269 |
| `precip_mm` | `float64` | `numeric` | 0.0% | 708 |
| `precip_in` | `float64` | `numeric` | 0.0% | 83 |
| `humidity` | `int64` | `numeric` | 0.0% | 99 |
| `cloud` | `int64` | `numeric` | 0.0% | 101 |
| `feels_like_celsius` | `float64` | `numeric` | 0.0% | 822 |
| `feels_like_fahrenheit` | `float64` | `numeric` | 0.0% | 1432 |
| `visibility_km` | `float64` | `numeric` | 0.0% | 116 |
| `visibility_miles` | `float64` | `numeric` | 0.0% | 16 |
| `uv_index` | `float64` | `numeric` | 0.0% | 163 |
| `gust_mph` | `float64` | `numeric` | 0.0% | 525 |
| `gust_kph` | `float64` | `numeric` | 0.0% | 798 |
| `air_quality_Carbon_Monoxide` | `float64` | `numeric` | 0.0% | 7901 |
| `air_quality_Ozone` | `float64` | `numeric` | 0.0% | 690 |
| `air_quality_Nitrogen_dioxide` | `float64` | `numeric` | 0.0% | 3544 |
| `air_quality_Sulphur_dioxide` | `float64` | `numeric` | 0.0% | 3450 |
| `air_quality_PM2.5` | `float64` | `numeric` | 0.0% | 5543 |
| `air_quality_PM10` | `float64` | `numeric` | 0.0% | 8167 |
| `air_quality_us-epa-index` | `int64` | `numeric` | 0.0% | 6 |
| `air_quality_gb-defra-index` | `int64` | `numeric` | 0.0% | 10 |
| `sunrise` | `str` | `text_or_time_string` | 0.0% | 522 |
| `sunset` | `str` | `text_or_time_string` | 0.0% | 570 |
| `moonrise` | `str` | `text_or_time_string` | 0.0% | 1445 |
| `moonset` | `str` | `text_or_time_string` | 0.0% | 1445 |
| `moon_phase` | `str` | `categorical` | 0.0% | 8 |
| `moon_illumination` | `int64` | `numeric` | 0.0% | 101 |

## 8. Data Leakage Risks & Mitigations
- **[CRITICAL] Unit-duplicate columns**: Drop imperial unit duplicates before modeling temperature_celsius, wind_kph, pressure_mb, precip_mm, or visibility_km.
- **[HIGH] Contemporaneous same-timestamp targets/proxies**: For true t+1 forecasting, shift predictor features strictly to <= t (lagged observations) rather than using same-day t+1 measurements.
- **[CRITICAL] Random train/test split temporal leakage**: Never use random shuffled splits; enforce chronological cutoff splits on last_updated_epoch across all cities.
- **[MEDIUM] Global preprocessing statistics leakage**: Fit scalers, imputers, and encoders exclusively on the chronological training partition.
