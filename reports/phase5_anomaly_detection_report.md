# ClimateCast AI — Phase 5 Anomaly Detection Report

**Generated (UTC):** `2026-12-07T05:54:12.198239+00:00`  
**Raw Rows Audited:** `170,928` | **Cleaned Eligible Rows Audited:** `166,996`  
**Anomaly Summary Artifact:** [anomaly_summary.json](file:///c:/Users/HP/OneDrive/Desktop/PM%20Accelerator/reports/anomaly_summary.json)  
**Isolation Forest Artifact:** `models/anomaly_isolation_forest.joblib` (`contamination=0.01`, `116,928` chronologically earliest <=70% cleaned eligible rows)  
**Detection Module:** [anomaly.py](file:///c:/Users/HP/OneDrive/Desktop/PM%20Accelerator/ml-service/app/ml/anomaly.py)

---

## 1. Taxonomy: Separating Data Errors from True Meteorological Extremes

To avoid conflating sensor/encoding bugs with hazardous real weather, ClimateCast AI strictly separates every detection into three categories:
1. **`data_quality_error`:** Physically impossible bounds or negative encoding sentinels (`-9999.0` pollutants, `>60 °C` surface air temperature, `>450 km/h` wind/gust, `>1090 mb` pressure). Nullified in the cleaned ML dataset rather than fabricated.
2. **`statistical_anomaly`:** Deviations identified either per-city via causal trailing `14`-day **Rolling MAD Modified Z-Score** (`|Z| >= 4.0`) or multivariately across `7` variables via **Isolation Forest** (`temperature_celsius`, `humidity`, `wind_kph`, `pressure_mb`, `precip_mm`, `air_quality_PM2.5`, `air_quality_Ozone`).
3. **`potentially_unusual_meteorological_event`:** Physically plausible extremes such as hazardous `PM2.5 >= 150.5 µg/m³`, extreme heat `45–60 °C` or cold `-90 to -20 °C`, gale/storm winds `80–450 km/h`, heavy precipitation bursts `>= 30 mm`, and low unreduced barometric pressure `500–850 mb` at high-altitude cities.

---

## 2. Dataset-Wide Detection Counts

| Category / Detector | Flagged Count | Share of Audited Scope | Detection Method(s) |
| :--- | ---: | ---: | :--- |
| `data_quality_error` | `9` | `0.0053%` of `170,928` raw rows | Physical range & negative sentinel rules |
| `potentially_unusual_meteorological_event` | `1,991` | `1.165%` of `170,928` raw rows | `air_quality_hazardous_threshold` (`1,702`), `extreme_weather_threshold` (`279`), `high_altitude_station_pressure_check` (`10`) |
| `statistical_anomaly` (Rolling 14d MAD Z-score on Temp) | `2,931` | `1.755%` of `166,996` cleaned eligible rows | Causal trailing 14-day city median + MAD (`shift(1)`, `|Z| >= 4.0`) |
| `statistical_anomaly` (Multivariate Isolation Forest) | `1,333` | `0.798%` of `166,996` cleaned eligible rows | `IsolationForest(n_estimators=150, contamination=0.01)` |

Breakdown of the `1,991` `potentially_unusual_meteorological_event` flags by variable:
* `air_quality_PM2.5`: `1,702` events
* `temperature_celsius`: `268` events (`>=45°C` or `<=-20°C`)
* `pressure_mb` (`500–850 mb`): `10` high-altitude/cyclone pressure events
* `wind_kph` (`80–450 km/h`): `6` gale/storm events
* `precip_mm` (`>=30 mm`): `5` heavy precipitation events

---

## 3. Verified Examples Across All Categories

### A. All `9` Data-Quality Errors Flagged (`GlobalWeatherRepository.csv`)
| Location | Timestamp | Variable | Observed Value | Root Cause Diagnosis |
| :--- | :--- | :--- | ---: | :--- |
| `Antigua and Barbuda / Saint John's` | `2024-06-11 10:00` | `air_quality_Carbon_Monoxide` | `-9999.0` | Negative missing-data sentinel |
| `Burundi / Bujumbura` | `2024-06-23 15:45` | `wind_kph` | `2963.2` | Exceeds surface wind limit `450 km/h` |
| `Burundi / Bujumbura` | `2024-06-23 15:45` | `gust_kph` | `2970.4` | Exceeds surface gust limit `450 km/h` |
| `Kiribati / Tarawa` | `2024-07-17 00:45` | `air_quality_Sulphur_dioxide` | `-9999.0` | Negative missing-data sentinel |
| `Honduras / Tegucigalpa` | `2025-01-28 05:00` | `pressure_mb` | `3006.0` | Exceeds `1090 mb` atmospheric bound |
| `Iran / Tehran` | `2025-02-09 14:00` | `pressure_mb` | `3000.0` | Exceeds `1090 mb` atmospheric bound |
| `Saudi Arabia / Riyadh` | `2025-02-25 13:00` | `air_quality_PM10` | `-1848.15` | Negative particulate sensor error |
| `Saudi Arabia / Riyadh` | `2026-01-25 10:00` | `air_quality_PM10` | `-998.15` | Negative particulate sensor error |
| `Fiji Islands / Suva` | `2026-04-24 18:30` | `temperature_celsius` | `79.3` | Exceeds `60 °C` Earth surface bound |

### B. Representative Unusual Meteorological Events
* **Hazardous Particulate Haze:** `Chile / Santiago` (`2024-05-28 10:30`: `PM2.5 = 981.8 µg/m³`; `2024-05-16`: `714.1 µg/m³`), `Indonesia / Jakarta` (`2024-05-17`: `798.5 µg/m³`, `2024-05-21`: `874.9 µg/m³`).
* **Storm-Force Wind:** `Burundi / Bujumbura` (`2024-05-21 16:45`: `wind_kph = 258.8 km/h`, flagged as extreme meteorological event pending local confirmation).
* **High-Altitude Unreduced Pressure (Non-Error):** `Ethiopia / Addis Ababa` (`771.0 mb`, verified via API & unit tests as `potentially_unusual_meteorological_event` due to `~2,355 m` elevation rather than discarded as sensor corruption).

### C. Top Statistical Anomalies
* **Rolling 14-Day MAD Z-Score (`temperature_celsius`):**
  * `Venezuela / Caracas` (`2025-08-14T08:15:00Z`): `16.2 °C` vs trailing 14d median `24.1 °C` (`|Z| = 42.628`)
  * `Congo / Brazzaville` (`2025-02-15T10:15:00Z`): `33.1 °C` vs `28.1 °C` (`|Z| = 33.387`) and `2025-02-16`: `24.0 °C` (`|Z| = 27.991`)
  * `Bhutan / Thimphu` (`2025-10-23T07:30:00Z`): `5.9 °C` vs `17.6 °C` (`|Z| = 31.701`)
* **Multivariate Isolation Forest (`7` features):**
  * `Kuwait / Kuwait City` (`2025-07-01T09:00:00Z`, score `0.1247`): `43.7 °C`, `42.1 km/h` wind, `996.0 mb`, `PM2.5 = 353.165 µg/m³` (extreme summer dust-heat co-occurrence)
  * `Iceland / Vestmannaeyjar` (`2025-02-06T10:15:00Z`, score `0.1023`): `8.0 °C`, `91.1 km/h` wind, `983.0 mb`, `precip = 2.02 mm` (North Atlantic gale-low)
  * `Ireland / Dublin` (`2026-01-27T07:00:00Z`, score `0.1020`): `7.1 °C`, `43.2 km/h`, `4.0 mm`, deep low `968.0 mb`

---

## 4. Historical Analytics Integration & Short-Term Caveat

[analytics.py](file:///c:/Users/HP/OneDrive/Desktop/PM%20Accelerator/ml-service/app/ml/analytics.py) pairs anomaly counts with empirical trends over `166,995` non-null temperature rows across `880` unique dates (`2024-05-16` to `2026-10-13`):
* **Global Eligible Cities Mean Temperature:** `21.464 °C` (median `23.5 °C`, std `9.241 °C`, range `-29.8` to `49.2 °C`).
* **PM2.5 Spearman Correlations (`global`):** Weak negative correlation with humidity (`-0.2605`), precip (`-0.2308`), wind (`-0.1154`); stronger seasonal pressure coupling in `India / New Delhi` (`+0.4572`, winter inversion haze, mean `PM2.5 = 103.19 µg/m³` vs `Iceland / Vestmannaeyjar` mean `4.381 µg/m³`).
* **Explicit Caveat Exposed on Every Analytics Response:** *"Observed trends reflect the available dataset span (~2.4 years: 2024-05 to 2026-10) and capture short-term seasonal/inter-annual variability; they do NOT establish long-term climate change."*
