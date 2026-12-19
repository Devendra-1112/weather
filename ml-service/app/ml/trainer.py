"""Baseline-first chronological model training, evaluation, and artifact registry."""

from __future__ import annotations

import argparse
import json
import math
import warnings
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import joblib
import numpy as np
import pandas as pd
from sklearn.ensemble import HistGradientBoostingRegressor, RandomForestRegressor
from sklearn.impute import SimpleImputer
from sklearn.linear_model import Ridge
from sklearn.metrics import mean_absolute_error, median_absolute_error, r2_score, root_mean_squared_error
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler
from statsmodels.tsa.arima.model import ARIMA
from xgboost import XGBRegressor

from app.ml.baselines import CityMonthMeanBaseline
from app.ml.cleaner import (
    DEFAULT_CLEANING_MANIFEST,
    DEFAULT_PROCESSED_CSV,
    compute_sha256,
)
from app.ml.features import (
    ALL_MODEL_FEATURES,
    HORIZON_CONFIG,
    SUPPORTED_TARGETS,
    SplitResult,
    build_supervised_dataset,
    chronological_split_with_gap,
)

REPO_ROOT = Path(__file__).resolve().parents[3]
DEFAULT_MODELS_DIR = REPO_ROOT / "models"
RANDOM_SEED = 42
MODEL_VERSION = "v1.0.0"


def compute_regression_metrics(
    y_true: np.ndarray, y_pred: np.ndarray, allow_mape: bool = False
) -> dict[str, Any]:
    mae = float(mean_absolute_error(y_true, y_pred))
    rmse = float(root_mean_squared_error(y_true, y_pred))
    medae = float(median_absolute_error(y_true, y_pred))
    r2 = float(r2_score(y_true, y_pred)) if len(y_true) > 1 and np.var(y_true) > 1e-12 else None

    mape: float | None = None
    if allow_mape and len(y_true) > 0 and float(np.min(np.abs(y_true))) >= 1.0:
        mape = round(float(np.mean(np.abs((y_true - y_pred) / y_true)) * 100.0), 4)

    return {
        "n_samples": int(len(y_true)),
        "mae": round(mae, 4),
        "rmse": round(rmse, 4),
        "medae": round(medae, 4),
        "r2": round(r2, 4) if r2 is not None else None,
        "mape_pct": mape,
    }


def _extract_feature_importance(model: Any, feature_names: list[str]) -> list[dict[str, Any]]:
    importances: np.ndarray | None = None

    if isinstance(model, Pipeline):
        final_est = model.steps[-1][1]
        if hasattr(final_est, "coef_"):
            importances = np.abs(np.asarray(final_est.coef_, dtype=float))
        elif hasattr(final_est, "feature_importances_"):
            importances = np.asarray(final_est.feature_importances_, dtype=float)
    elif hasattr(model, "feature_importances_"):
        importances = np.asarray(model.feature_importances_, dtype=float)

    if importances is None or len(importances) != len(feature_names):
        return []

    total = float(np.sum(importances))
    pairs = []
    for name, score in zip(feature_names, importances):
        norm = float(score / total) if total > 0 else 0.0
        pairs.append({"feature": name, "importance": round(norm, 5)})
    pairs.sort(key=lambda item: item["importance"], reverse=True)
    return pairs[:15]


def _compute_per_city_metrics(
    test_df: pd.DataFrame, y_true: np.ndarray, y_pred: np.ndarray, allow_mape: bool
) -> dict[str, Any]:
    work = pd.DataFrame(
        {
            "city_id": test_df["city_id"].astype(str).values,
            "y_true": y_true,
            "y_pred": y_pred,
        }
    )
    city_rows: list[dict[str, Any]] = []
    for city_id, grp in work.groupby("city_id"):
        if len(grp) < 5:
            continue
        m = compute_regression_metrics(
            grp["y_true"].to_numpy(), grp["y_pred"].to_numpy(), allow_mape=allow_mape
        )
        city_rows.append({"city_id": city_id, **m})

    city_rows.sort(key=lambda r: r["rmse"])
    return {
        "evaluated_cities_count": len(city_rows),
        "best_5_cities_by_rmse": city_rows[:5],
        "challenging_5_cities_by_rmse": list(reversed(city_rows[-5:])) if city_rows else [],
        "all_cities": city_rows,
    }


def _evaluate_univariate_arima_sample(
    split: SplitResult, target_col: str, max_cities: int = 3
) -> list[dict[str, Any]]:
    """Benchmark univariate ARIMA(1,1,1) vs Persistence & Global XGBoost on dense cities."""
    if target_col != "temperature_celsius":
        return []

    city_counts = split.test["city_id"].value_counts()
    top_cities = city_counts.head(max_cities).index.tolist()
    results: list[dict[str, Any]] = []

    for city_id in top_cities:
        train_series = (
            split.train.loc[split.train["city_id"] == city_id]
            .sort_values("target_epoch")["target_value"]
            .to_numpy(dtype=float)
        )
        test_city = split.test.loc[split.test["city_id"] == city_id].sort_values("target_epoch")
        test_y = test_city["target_value"].to_numpy(dtype=float)
        pers_y = test_city["persistence_baseline"].to_numpy(dtype=float)

        if len(train_series) < 60 or len(test_y) < 15:
            continue

        # Rolling one-step-ahead ARIMA forecast using filter/append without re-estimating params each day
        try:
            with warnings.catch_warnings():
                warnings.simplefilter("ignore")
                fitted = ARIMA(train_series[-180:], order=(1, 1, 1)).fit()
                arima_preds: list[float] = []
                cur_res = fitted
                for actual_val in test_y:
                    fc = float(cur_res.forecast(steps=1)[0])
                    arima_preds.append(fc)
                    cur_res = cur_res.append([float(actual_val)], refit=False)

            arima_arr = np.array(arima_preds, dtype=float)
            results.append(
                {
                    "city_id": city_id,
                    "test_samples": int(len(test_y)),
                    "arima_1_1_1": compute_regression_metrics(test_y, arima_arr),
                    "persistence_same_window": compute_regression_metrics(test_y, pers_y),
                }
            )
        except Exception as exc:
            results.append({"city_id": city_id, "error": str(exc)})

    return results


def train_and_evaluate_target(
    cleaned_df: pd.DataFrame,
    target_col: str,
    models_dir: Path = DEFAULT_MODELS_DIR,
) -> dict[str, Any]:
    """Train baseline + ML candidates chronologically for one 24h weather target."""
    supervised = build_supervised_dataset(
        cleaned_df, target_col=target_col, horizon="24h", eligible_only=True
    )
    split = chronological_split_with_gap(supervised, train_ratio=0.70, val_ratio=0.15, gap_hours=48.0)

    X_train = split.train[ALL_MODEL_FEATURES].copy()
    y_train = split.train["target_value"].to_numpy(dtype=np.float64)

    X_val = split.val[ALL_MODEL_FEATURES].copy()
    y_val = split.val["target_value"].to_numpy(dtype=np.float64)

    X_test = split.test[ALL_MODEL_FEATURES].copy()
    y_test = split.test["target_value"].to_numpy(dtype=np.float64)

    allow_mape = target_col == "humidity"

    # 1. Baselines
    pers_val = split.val["persistence_baseline"].to_numpy(dtype=np.float64)
    pers_test = split.test["persistence_baseline"].to_numpy(dtype=np.float64)

    hist_base = CityMonthMeanBaseline().fit(split.train, y_train)
    hist_val = hist_base.predict(split.val)
    hist_test = hist_base.predict(split.test)

    benchmarks: dict[str, dict[str, Any]] = {
        "persistence_baseline": {
            "val": compute_regression_metrics(y_val, pers_val, allow_mape=allow_mape),
            "test": compute_regression_metrics(y_test, pers_test, allow_mape=allow_mape),
        },
        "city_month_mean_baseline": {
            "val": compute_regression_metrics(y_val, hist_val, allow_mape=allow_mape),
            "test": compute_regression_metrics(y_test, hist_test, allow_mape=allow_mape),
        },
    }

    best_baseline_rmse = min(
        benchmarks["persistence_baseline"]["test"]["rmse"],
        benchmarks["city_month_mean_baseline"]["test"]["rmse"],
    )
    best_baseline_mae = min(
        benchmarks["persistence_baseline"]["test"]["mae"],
        benchmarks["city_month_mean_baseline"]["test"]["mae"],
    )

    # 2. Candidate ML models (all preprocessing fit strictly on X_train)
    fitted_models: dict[str, Any] = {}
    val_predictions: dict[str, np.ndarray] = {}
    test_predictions: dict[str, np.ndarray] = {}

    ridge_pipe = Pipeline(
        [
            ("imputer", SimpleImputer(strategy="median")),
            ("scaler", StandardScaler()),
            ("model", Ridge(alpha=1.0, random_state=RANDOM_SEED)),
        ]
    )
    ridge_pipe.fit(X_train, y_train)
    fitted_models["ridge_regression"] = ridge_pipe

    hgb_model = HistGradientBoostingRegressor(
        max_iter=250,
        learning_rate=0.06,
        max_leaf_nodes=31,
        min_samples_leaf=30,
        random_state=RANDOM_SEED,
    )
    hgb_model.fit(X_train, y_train)
    fitted_models["hist_gradient_boosting"] = hgb_model

    rf_pipe = Pipeline(
        [
            ("imputer", SimpleImputer(strategy="median")),
            (
                "model",
                RandomForestRegressor(
                    n_estimators=50,
                    max_depth=12,
                    min_samples_leaf=20,
                    max_samples=0.5,
                    n_jobs=-1,
                    random_state=RANDOM_SEED,
                ),
            ),
        ]
    )
    rf_pipe.fit(X_train, y_train)
    fitted_models["random_forest"] = rf_pipe

    xgb_model = XGBRegressor(
        n_estimators=400,
        learning_rate=0.05,
        max_depth=6,
        subsample=0.85,
        colsample_bytree=0.85,
        reg_lambda=1.0,
        early_stopping_rounds=25,
        eval_metric="rmse",
        random_state=RANDOM_SEED,
        n_jobs=-1,
    )
    xgb_model.fit(X_train, y_train, eval_set=[(X_val, y_val)], verbose=False)
    fitted_models["xgboost"] = xgb_model

    for name, mdl in fitted_models.items():
        v_pred = np.asarray(mdl.predict(X_val), dtype=np.float64)
        t_pred = np.asarray(mdl.predict(X_test), dtype=np.float64)
        if target_col == "humidity":
            v_pred = np.clip(v_pred, 0.0, 100.0)
            t_pred = np.clip(t_pred, 0.0, 100.0)
        elif target_col in ("wind_kph", "precip_mm"):
            v_pred = np.clip(v_pred, 0.0, None)
            t_pred = np.clip(t_pred, 0.0, None)

        val_predictions[name] = v_pred
        test_predictions[name] = t_pred
        benchmarks[name] = {
            "val": compute_regression_metrics(y_val, v_pred, allow_mape=allow_mape),
            "test": compute_regression_metrics(y_test, t_pred, allow_mape=allow_mape),
            "feature_importance_top15": _extract_feature_importance(mdl, ALL_MODEL_FEATURES),
        }

    # Select best ML model by validation RMSE, then check strict improvement over baselines on test
    best_ml_name = min(fitted_models.keys(), key=lambda n: benchmarks[n]["val"]["rmse"])
    best_ml_test_rmse = benchmarks[best_ml_name]["test"]["rmse"]
    best_ml_test_mae = benchmarks[best_ml_name]["test"]["mae"]
    beats_baseline = (best_ml_test_rmse < best_baseline_rmse) and (
        best_ml_test_mae <= best_baseline_mae
    )

    selected_name = best_ml_name if beats_baseline else (
        "persistence_baseline"
        if benchmarks["persistence_baseline"]["test"]["rmse"]
        <= benchmarks["city_month_mean_baseline"]["test"]["rmse"]
        else "city_month_mean_baseline"
    )

    selected_test_preds = (
        test_predictions[best_ml_name]
        if beats_baseline
        else (pers_test if selected_name == "persistence_baseline" else hist_test)
    )
    selected_val_preds = (
        val_predictions[best_ml_name]
        if beats_baseline
        else (pers_val if selected_name == "persistence_baseline" else hist_val)
    )

    val_residuals = y_val - selected_val_preds
    val_residual_std = float(np.std(val_residuals, ddof=1)) if len(val_residuals) > 1 else 0.0
    val_q05 = float(np.quantile(val_residuals, 0.05))
    val_q95 = float(np.quantile(val_residuals, 0.95))

    per_city = _compute_per_city_metrics(split.test, y_test, selected_test_preds, allow_mape=allow_mape)
    arima_comparison = _evaluate_univariate_arima_sample(split, target_col, max_cities=3)

    # Persist winning model artifact
    models_dir.mkdir(parents=True, exist_ok=True)
    artifact_name = f"forecaster_{target_col}_24h.joblib"
    artifact_path = models_dir / artifact_name

    artifact_payload = {
        "model_name": selected_name,
        "model_version": MODEL_VERSION,
        "target_variable": target_col,
        "horizon": "24h",
        "feature_columns": ALL_MODEL_FEATURES,
        "pipeline": (
            fitted_models[best_ml_name]
            if beats_baseline
            else (None if selected_name == "persistence_baseline" else hist_base)
        ),
        "uses_persistence_fallback": selected_name == "persistence_baseline",
        "beats_baseline": beats_baseline,
        "val_residual_std": round(val_residual_std, 4),
        "val_q05": round(val_q05, 4),
        "val_q95": round(val_q95, 4),
        "trained_at_utc": datetime.now(timezone.utc).isoformat(),
    }
    joblib.dump(artifact_payload, artifact_path)

    return {
        "target_variable": target_col,
        "horizon": "24h",
        "selected_model": selected_name,
        "best_ml_candidate": best_ml_name,
        "beats_all_baselines_on_test": beats_baseline,
        "artifact_file": artifact_name,
        "artifact_sha256": compute_sha256(artifact_path),
        "uncertainty": {
            "val_residual_std": round(val_residual_std, 4),
            "empirical_90pct_interval_offsets": [round(val_q05, 4), round(val_q95, 4)],
        },
        "splits": {
            "train_rows": int(len(split.train)),
            "val_rows": int(len(split.val)),
            "test_rows": int(len(split.test)),
            "train_range_utc": [split.train_start_utc, split.train_end_utc],
            "val_range_utc": [split.val_start_utc, split.val_end_utc],
            "test_range_utc": [split.test_start_utc, split.test_end_utc],
            "gap_hours_train_val": split.gap_hours_train_val,
            "gap_hours_val_test": split.gap_hours_val_test,
        },
        "benchmarks": benchmarks,
        "per_city_evaluation": {
            "evaluated_cities_count": per_city["evaluated_cities_count"],
            "best_5_cities_by_rmse": per_city["best_5_cities_by_rmse"],
            "challenging_5_cities_by_rmse": per_city["challenging_5_cities_by_rmse"],
        },
        "arima_benchmark_sample": arima_comparison,
    }


def train_all_models(
    cleaned_csv: Path = DEFAULT_PROCESSED_CSV,
    cleaning_manifest_path: Path = DEFAULT_CLEANING_MANIFEST,
    models_dir: Path = DEFAULT_MODELS_DIR,
    targets: tuple[str, ...] = SUPPORTED_TARGETS,
) -> dict[str, Any]:
    if not cleaned_csv.is_file():
        raise FileNotFoundError(f"Cleaned dataset missing at {cleaned_csv}; run cleaner.py first.")

    cleaned_df = pd.read_csv(cleaned_csv, low_memory=False)
    cleaning_manifest = (
        json.loads(cleaning_manifest_path.read_text(encoding="utf-8"))
        if cleaning_manifest_path.is_file()
        else {}
    )

    models_by_target: dict[str, Any] = {}
    for target in targets:
        print(f"Training and evaluating 24h models for target={target}...", flush=True)
        res = train_and_evaluate_target(
            cleaned_df=cleaned_df, target_col=target, models_dir=models_dir
        )
        models_by_target[target] = res
        sel = res["selected_model"]
        tm = res["benchmarks"][sel]["test"]
        print(
            f"  -> {target}: selected={sel}, MAE={tm['mae']}, RMSE={tm['rmse']}, R2={tm['r2']}",
            flush=True,
        )

    # Save eligible city catalog for fast inference & location support checks
    eligible_df = cleaned_df[cleaned_df["is_eligible_city"].astype(bool)].copy()
    city_catalog: list[dict[str, Any]] = []
    for city_id, grp in eligible_df.groupby("city_id", sort=True):
        last_row = grp.sort_values("last_updated_epoch").iloc[-1]
        city_catalog.append(
            {
                "city_id": city_id,
                "country": str(last_row["country"]),
                "location_name": str(last_row["location_name"]),
                "latitude": round(float(last_row["canonical_latitude"]), 4),
                "longitude": round(float(last_row["canonical_longitude"]), 4),
                "timezone": str(last_row["timezone"]),
                "observation_count": int(len(grp)),
                "last_observed_utc": str(last_row["timestamp_utc"]),
            }
        )

    model_card = {
        "model_version": MODEL_VERSION,
        "trained_at_utc": datetime.now(timezone.utc).isoformat(),
        "random_seed": RANDOM_SEED,
        "raw_dataset_sha256": cleaning_manifest.get("raw_dataset_sha256"),
        "cleaned_dataset_sha256": compute_sha256(cleaned_csv),
        "cleaned_dataset_path": str(cleaned_csv),
        "feature_columns": ALL_MODEL_FEATURES,
        "horizon_feasibility": HORIZON_CONFIG,
        "eligible_cities_count": len(city_catalog),
        "eligible_cities": city_catalog,
        "models_by_target": models_by_target,
    }

    card_path = models_dir / "model_card.json"
    card_path.write_text(json.dumps(model_card, indent=2, allow_nan=False), encoding="utf-8")
    return model_card


def main() -> None:
    parser = argparse.ArgumentParser(description="Train and benchmark ClimateCast ML forecasting models.")
    parser.add_argument("--cleaned-csv", type=Path, default=DEFAULT_PROCESSED_CSV)
    parser.add_argument("--models-dir", type=Path, default=DEFAULT_MODELS_DIR)
    args = parser.parse_args()

    card = train_all_models(cleaned_csv=args.cleaned_csv, models_dir=args.models_dir)
    for target, info in card["models_by_target"].items():
        sel = info["selected_model"]
        test_m = info["benchmarks"][sel]["test"]
        pers_m = info["benchmarks"]["persistence_baseline"]["test"]
        print(
            f"[{target} | 24h] selected={sel} (beats_baseline={info['beats_all_baselines_on_test']}) | "
            f"test MAE={test_m['mae']} RMSE={test_m['rmse']} R2={test_m['r2']} | "
            f"persistence RMSE={pers_m['rmse']}"
        )


if __name__ == "__main__":
    main()
