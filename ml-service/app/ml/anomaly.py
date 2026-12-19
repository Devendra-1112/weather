"""Multi-layer weather anomaly detection: data-quality, statistical, and meteorological events.

Strictly separates:
1. data_quality_error (sentinels, negative pollutants, physically impossible values)
2. statistical_anomaly (city rolling MAD Z-score and multivariate Isolation Forest)
3. potentially_unusual_meteorological_event (valid extremes such as heatwaves, storms, high-altitude station pressure, severe haze)
"""

from __future__ import annotations

import argparse
import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import joblib
import numpy as np
import pandas as pd
from sklearn.ensemble import IsolationForest
from sklearn.impute import SimpleImputer
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler

from app.ml.cleaner import DEFAULT_PROCESSED_CSV, DEFAULT_RAW_CSV

REPO_ROOT = Path(__file__).resolve().parents[3]
DEFAULT_MODELS_DIR = REPO_ROOT / "models"
DEFAULT_ANOMALY_SUMMARY = REPO_ROOT / "reports" / "anomaly_summary.json"
RANDOM_SEED = 42

ISOLATION_FEATURES = [
    "temperature_celsius",
    "humidity",
    "wind_kph",
    "pressure_mb",
    "precip_mm",
    "air_quality_PM2.5",
    "air_quality_Ozone",
]


def evaluate_physical_and_event_rules(row: dict[str, Any]) -> list[dict[str, Any]]:
    """Inspect a single weather observation dict for data-quality vs unusual meteorological events."""
    loc = str(row.get("city_id") or row.get("location_name") or "Unknown")
    ts = str(row.get("timestamp_utc") or row.get("last_updated") or "Unknown")
    source = str(row.get("data_source") or "GlobalWeatherRepository")
    findings: list[dict[str, Any]] = []

    def add(
        variable: str,
        value: float,
        category: str,
        method: str,
        severity: str,
        score: float,
        explanation: str,
    ) -> None:
        findings.append(
            {
                "location": loc,
                "timestamp": ts,
                "variable": variable,
                "observed_value": round(float(value), 4),
                "category": category,
                "detection_method": method,
                "severity": severity,
                "anomaly_score": round(float(score), 4),
                "explanation": explanation,
                "data_source": source,
            }
        )

    def _num(key: str) -> float | None:
        v = row.get(key)
        if v is None:
            return None
        try:
            f = float(v)
            return f if np.isfinite(f) else None
        except (TypeError, ValueError):
            return None

    temp = _num("temperature_celsius")
    wind = _num("wind_kph")
    gust = _num("gust_kph")
    pres = _num("pressure_mb")
    prec = _num("precip_mm")
    hum = _num("humidity")
    co = _num("air_quality_Carbon_Monoxide")
    so2 = _num("air_quality_Sulphur_dioxide")
    pm25 = _num("air_quality_PM2.5")
    pm10 = _num("air_quality_PM10")

    # 1. Data quality errors
    if co is not None and co < 0:
        add("air_quality_Carbon_Monoxide", co, "data_quality_error", "physical_range_rule", "high", 1.0,
            "Negative CO concentration (sentinel code such as -9999); physically impossible.")
    if so2 is not None and so2 < 0:
        add("air_quality_Sulphur_dioxide", so2, "data_quality_error", "physical_range_rule", "high", 1.0,
            "Negative SO2 concentration (sentinel code such as -9999); physically impossible.")
    if pm10 is not None and pm10 < 0:
        add("air_quality_PM10", pm10, "data_quality_error", "physical_range_rule", "high", 1.0,
            "Negative PM10 concentration; particulate sensor calibration/encoding error.")
    if pm25 is not None and pm25 < 0:
        add("air_quality_PM2.5", pm25, "data_quality_error", "physical_range_rule", "high", 1.0,
            "Negative PM2.5 concentration; physically impossible.")
    if temp is not None and (temp < -90.0 or temp > 60.0):
        add("temperature_celsius", temp, "data_quality_error", "physical_range_rule", "high", 1.0,
            f"Surface air temperature {temp}°C exceeds plausible Earth meteorological bounds [-90, 60]°C.")
    if wind is not None and (wind < 0.0 or wind > 450.0):
        add("wind_kph", wind, "data_quality_error", "physical_range_rule", "high", 1.0,
            f"Wind speed {wind} km/h exceeds plausible surface wind range [0, 450] km/h.")
    if gust is not None and (gust < 0.0 or gust > 450.0):
        add("gust_kph", gust, "data_quality_error", "physical_range_rule", "high", 1.0,
            f"Wind gust {gust} km/h exceeds plausible surface gust range [0, 450] km/h.")
    if pres is not None and (pres < 500.0 or pres > 1090.0):
        add("pressure_mb", pres, "data_quality_error", "physical_range_rule", "high", 1.0,
            f"Surface pressure {pres} mb outside physically plausible range [500, 1090] mb.")
    if hum is not None and (hum < 0.0 or hum > 100.0):
        add("humidity", hum, "data_quality_error", "physical_range_rule", "high", 1.0,
            f"Relative humidity {hum}% outside valid bounds [0, 100]%.")

    # 2. Potentially unusual (yet physically plausible) meteorological events
    if temp is not None and 45.0 <= temp <= 60.0:
        add("temperature_celsius", temp, "potentially_unusual_meteorological_event", "extreme_weather_threshold",
            "medium", (temp - 40.0) / 20.0, f"Extreme heat observation ({temp}°C).")
    elif temp is not None and -90.0 <= temp <= -20.0:
        add("temperature_celsius", temp, "potentially_unusual_meteorological_event", "extreme_weather_threshold",
            "medium", abs(temp + 15.0) / 40.0, f"Extreme cold observation ({temp}°C).")

    if wind is not None and 80.0 <= wind <= 450.0:
        add("wind_kph", wind, "potentially_unusual_meteorological_event", "extreme_weather_threshold",
            "high" if wind >= 120.0 else "medium", min(1.0, wind / 250.0),
            f"Gale/storm-force wind speed ({wind} km/h); verify local storm reports before treating as error.")

    if prec is not None and prec >= 30.0:
        add("precip_mm", prec, "potentially_unusual_meteorological_event", "extreme_weather_threshold",
            "high" if prec >= 50.0 else "medium", min(1.0, prec / 80.0),
            f"Heavy precipitation burst ({prec} mm).")

    if pres is not None and 500.0 <= pres < 850.0:
        add("pressure_mb", pres, "potentially_unusual_meteorological_event", "high_altitude_station_pressure_check",
            "low", 0.5,
            f"Low barometric pressure ({pres} mb), consistent with unreduced high-altitude station pressure (>1,400 m elevation) or intense cyclone.")

    if pm25 is not None and pm25 >= 150.5:
        add("air_quality_PM2.5", pm25, "potentially_unusual_meteorological_event", "air_quality_hazardous_threshold",
            "high" if pm25 >= 250.5 else "medium", min(1.0, pm25 / 500.0),
            f"Severe PM2.5 pollution episode ({pm25} µg/m³).")

    return findings


def train_isolation_forest_detector(
    cleaned_df: pd.DataFrame,
    models_dir: Path = DEFAULT_MODELS_DIR,
) -> tuple[Pipeline, dict[str, Any]]:
    """Fit Isolation Forest strictly on cleaned, chronologically early (<=70%) eligible rows."""
    work = cleaned_df.copy()
    if "is_eligible_city" in work.columns:
        work = work[work["is_eligible_city"].astype(bool)].copy()

    work = work.sort_values("last_updated_epoch").reset_index(drop=True)
    cutoff_epoch = float(work["last_updated_epoch"].quantile(0.70))
    train_df = work[work["last_updated_epoch"] <= cutoff_epoch]
    X_train = train_df[ISOLATION_FEATURES]

    pipe = Pipeline(
        [
            ("imputer", SimpleImputer(strategy="median")),
            ("scaler", StandardScaler()),
            (
                "iforest",
                IsolationForest(
                    n_estimators=150,
                    contamination=0.01,
                    random_state=RANDOM_SEED,
                    n_jobs=-1,
                ),
            ),
        ]
    )
    pipe.fit(X_train)

    # Save baseline stats for explaining which feature contributed most
    medians = X_train.median().to_dict()
    iqrs = (X_train.quantile(0.75) - X_train.quantile(0.25)).replace(0, 1.0).to_dict()

    models_dir.mkdir(parents=True, exist_ok=True)
    artifact_path = models_dir / "anomaly_isolation_forest.joblib"
    bundle = {
        "pipeline": pipe,
        "features": ISOLATION_FEATURES,
        "medians": {k: float(v) for k, v in medians.items()},
        "iqrs": {k: float(v) for k, v in iqrs.items()},
        "trained_at_utc": datetime.now(timezone.utc).isoformat(),
        "train_rows": int(len(X_train)),
    }
    joblib.dump(bundle, artifact_path)

    return pipe, {
        "artifact_file": artifact_path.name,
        "train_rows": int(len(X_train)),
        "features": ISOLATION_FEATURES,
        "contamination": 0.01,
    }


def detect_anomalies_in_observations(
    observations: list[dict[str, Any]],
    models_dir: Path = DEFAULT_MODELS_DIR,
) -> dict[str, Any]:
    """Run physical validation rules + trained Isolation Forest on user/API observations."""
    all_findings: list[dict[str, Any]] = []
    for obs in observations:
        all_findings.extend(evaluate_physical_and_event_rules(obs))

    artifact_path = models_dir / "anomaly_isolation_forest.joblib"
    iforest_used = artifact_path.is_file()
    if iforest_used and observations:
        bundle = joblib.load(artifact_path)
        pipe: Pipeline = bundle["pipeline"]
        feats: list[str] = bundle["features"]
        medians: dict[str, float] = bundle["medians"]
        iqrs: dict[str, float] = bundle["iqrs"]

        df_in = pd.DataFrame(observations)
        for col in feats:
            if col not in df_in.columns:
                df_in[col] = np.nan
            df_in[col] = pd.to_numeric(df_in[col], errors="coerce")

        preds = pipe.predict(df_in[feats])
        scores = -pipe.decision_function(df_in[feats])  # higher = more anomalous

        for idx, (pred, score) in enumerate(zip(preds, scores)):
            if pred == -1:
                row = observations[idx]
                loc = str(row.get("city_id") or row.get("location_name") or "Unknown")
                ts = str(row.get("timestamp_utc") or row.get("last_updated") or "Unknown")
                src = str(row.get("data_source") or "user_observation")
                # Identify top deviating feature
                best_col = "multivariate_profile"
                best_z = 0.0
                best_val = 0.0
                for c in feats:
                    val = df_in.iloc[idx][c]
                    if pd.notna(val):
                        z = abs(float(val) - medians[c]) / max(1e-6, iqrs[c])
                        if z > best_z:
                            best_z = z
                            best_col = c
                            best_val = float(val)

                all_findings.append(
                    {
                        "location": loc,
                        "timestamp": ts,
                        "variable": best_col,
                        "observed_value": round(best_val, 4),
                        "category": "statistical_anomaly",
                        "detection_method": "isolation_forest",
                        "severity": "high" if score > 0.12 else "medium",
                        "anomaly_score": round(float(score), 4),
                        "explanation": (
                            f"Multivariate atmospheric/air-quality combination flagged by Isolation Forest "
                            f"(strongest deviation in {best_col}={best_val:.2f}, robust_iqr_z={best_z:.2f})."
                        ),
                        "data_source": src,
                    }
                )

    counts_by_category: dict[str, int] = {
        "data_quality_error": 0,
        "statistical_anomaly": 0,
        "potentially_unusual_meteorological_event": 0,
    }
    for f in all_findings:
        cat = str(f["category"])
        counts_by_category[cat] = counts_by_category.get(cat, 0) + 1

    return {
        "observations_evaluated": len(observations),
        "isolation_forest_applied": iforest_used,
        "total_anomalies_detected": len(all_findings),
        "counts_by_category": counts_by_category,
        "anomalies": all_findings,
    }


def generate_dataset_anomaly_report(
    raw_csv: Path = DEFAULT_RAW_CSV,
    cleaned_csv: Path = DEFAULT_PROCESSED_CSV,
    models_dir: Path = DEFAULT_MODELS_DIR,
    out_path: Path = DEFAULT_ANOMALY_SUMMARY,
) -> dict[str, Any]:
    """Audit raw data-quality errors, cleaned meteorological extremes, and Isolation Forest/rolling Z anomalies."""
    raw_df = pd.read_csv(raw_csv, low_memory=False)
    cleaned_df = pd.read_csv(cleaned_csv, low_memory=False)

    # 1. Inspect raw rows for data-quality errors & physical events
    dq_events: list[dict[str, Any]] = []
    meteo_events: list[dict[str, Any]] = []

    suspect_raw = raw_df[
        (raw_df["air_quality_Carbon_Monoxide"] < 0)
        | (raw_df["air_quality_Sulphur_dioxide"] < 0)
        | (raw_df["air_quality_PM10"] < 0)
        | (raw_df["temperature_celsius"] < -90)
        | (raw_df["temperature_celsius"] > 60)
        | (raw_df["temperature_celsius"] >= 45)
        | (raw_df["temperature_celsius"] <= -20)
        | (raw_df["wind_kph"] >= 80)
        | (raw_df["gust_kph"] > 450)
        | (raw_df["pressure_mb"] < 850)
        | (raw_df["pressure_mb"] > 1090)
        | (raw_df["precip_mm"] >= 30)
        | (raw_df["air_quality_PM2.5"] >= 150.5)
    ]

    for row in suspect_raw.to_dict(orient="records"):
        row["city_id"] = f"{row.get('country')} / {row.get('location_name')}"
        row["data_source"] = "GlobalWeatherRepository.csv"
        for finding in evaluate_physical_and_event_rules(row):
            if finding["category"] == "data_quality_error":
                dq_events.append(finding)
            elif finding["category"] == "potentially_unusual_meteorological_event":
                meteo_events.append(finding)

    # 2. Rolling 14-day city-relative MAD Z-score on temperature_celsius (on cleaned eligible cities)
    eligible = cleaned_df[cleaned_df["is_eligible_city"].astype(bool)].sort_values(
        ["city_id", "last_updated_epoch"]
    )
    rolling_stat_anomalies: list[dict[str, Any]] = []
    for city_id, grp in eligible.groupby("city_id", sort=False):
        s = grp["temperature_celsius"]
        med = s.rolling(14, min_periods=7).median().shift(1)
        mad = (s - med).abs().rolling(14, min_periods=7).median().shift(1)
        robust_z = (s - med) / (1.4826 * mad.replace(0, np.nan))
        flagged = grp[robust_z.abs() >= 4.0]
        for idx, row in flagged.iterrows():
            z_val = float(robust_z.loc[idx])
            rolling_stat_anomalies.append(
                {
                    "location": str(city_id),
                    "timestamp": str(row["timestamp_utc"]),
                    "variable": "temperature_celsius",
                    "observed_value": round(float(row["temperature_celsius"]), 2),
                    "category": "statistical_anomaly",
                    "detection_method": "rolling_14d_mad_zscore",
                    "severity": "high" if abs(z_val) >= 5.5 else "medium",
                    "anomaly_score": round(abs(z_val), 3),
                    "explanation": (
                        f"Temperature {row['temperature_celsius']}°C deviated by modified Z-score={z_val:.2f} "
                        f"from trailing 14-day city median ({med.loc[idx]:.1f}°C)."
                    ),
                    "data_source": "global_weather_cleaned_v1.csv",
                }
            )

    rolling_stat_anomalies.sort(key=lambda x: x["anomaly_score"], reverse=True)

    # 3. Train & evaluate multivariate Isolation Forest on cleaned eligible dataset
    iforest_pipe, iforest_meta = train_isolation_forest_detector(cleaned_df, models_dir=models_dir)
    iforest_scores = -iforest_pipe.decision_function(eligible[ISOLATION_FEATURES])
    iforest_preds = iforest_pipe.predict(eligible[ISOLATION_FEATURES])
    iforest_flagged_count = int((iforest_preds == -1).sum())

    top_iforest_idx = np.argsort(iforest_scores)[::-1][:15]
    top_iforest_events = []
    for pos in top_iforest_idx:
        row = eligible.iloc[int(pos)]
        top_iforest_events.append(
            {
                "location": str(row["city_id"]),
                "timestamp": str(row["timestamp_utc"]),
                "variable": "multivariate_profile",
                "observed_value": round(float(row["temperature_celsius"]), 2)
                if pd.notna(row["temperature_celsius"])
                else None,
                "category": "statistical_anomaly",
                "detection_method": "isolation_forest",
                "severity": "high",
                "anomaly_score": round(float(iforest_scores[int(pos)]), 4),
                "explanation": (
                    f"Temp={row['temperature_celsius']}°C, Wind={row['wind_kph']} km/h, "
                    f"Precip={row['precip_mm']} mm, Pressure={row['pressure_mb']} mb, "
                    f"PM2.5={row['air_quality_PM2.5']} µg/m³."
                ),
                "data_source": "global_weather_cleaned_v1.csv",
            }
        )

    summary = {
        "generated_at_utc": datetime.now(timezone.utc).isoformat(),
        "raw_rows_audited": int(len(raw_df)),
        "cleaned_eligible_rows_audited": int(len(eligible)),
        "isolation_forest_model": {
            **iforest_meta,
            "flagged_eligible_observations_count": iforest_flagged_count,
            "flagged_pct": round((iforest_flagged_count / max(1, len(eligible))) * 100.0, 3),
        },
        "counts_by_category": {
            "data_quality_error": len(dq_events),
            "potentially_unusual_meteorological_event": len(meteo_events),
            "rolling_14d_temperature_statistical_anomalies": len(rolling_stat_anomalies),
            "isolation_forest_multivariate_anomalies": iforest_flagged_count,
        },
        "data_quality_errors_all": dq_events,
        "top_meteorological_events_sample": sorted(
            meteo_events, key=lambda x: x["anomaly_score"], reverse=True
        )[:25],
        "top_rolling_statistical_anomalies": rolling_stat_anomalies[:20],
        "top_isolation_forest_anomalies": top_iforest_events,
    }

    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(summary, indent=2, allow_nan=False), encoding="utf-8")
    return summary


def main() -> None:
    parser = argparse.ArgumentParser(description="Run weather anomaly detection & train Isolation Forest.")
    parser.add_argument("--raw", type=Path, default=DEFAULT_RAW_CSV)
    parser.add_argument("--cleaned", type=Path, default=DEFAULT_PROCESSED_CSV)
    parser.add_argument("--models-dir", type=Path, default=DEFAULT_MODELS_DIR)
    parser.add_argument("--out", type=Path, default=DEFAULT_ANOMALY_SUMMARY)
    args = parser.parse_args()

    res = generate_dataset_anomaly_report(args.raw, args.cleaned, args.models_dir, args.out)
    print("Anomaly Summary:", res["counts_by_category"])


if __name__ == "__main__":
    main()
