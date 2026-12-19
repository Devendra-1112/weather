"""Baseline forecasters isolated in an importable module for clean serialization."""

from __future__ import annotations

import numpy as np
import pandas as pd


class CityMonthMeanBaseline:
    """Historical mean per (city_id, target_month) fit strictly on training rows."""

    def __init__(self) -> None:
        self.city_month_means: dict[tuple[str, float], float] = {}
        self.city_means: dict[str, float] = {}
        self.global_mean: float = 0.0

    def fit(self, df: pd.DataFrame, y: np.ndarray) -> "CityMonthMeanBaseline":
        work = pd.DataFrame(
            {
                "city_id": df["city_id"].astype(str).values,
                "target_month": df["target_month"].astype(float).values,
                "y": y,
            }
        )
        self.global_mean = float(np.mean(y))
        self.city_means = work.groupby("city_id")["y"].mean().to_dict()
        self.city_month_means = work.groupby(["city_id", "target_month"])["y"].mean().to_dict()
        return self

    def predict(self, df: pd.DataFrame) -> np.ndarray:
        preds: list[float] = []
        for city_id, month in zip(df["city_id"].astype(str), df["target_month"].astype(float)):
            val = self.city_month_means.get((city_id, month))
            if val is None:
                val = self.city_means.get(city_id, self.global_mean)
            preds.append(float(val))
        return np.array(preds, dtype=np.float64)
