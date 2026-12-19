"""Production artifact, model version, dataset, and memory readiness verification."""

from __future__ import annotations

import json
import os
import sys
from pathlib import Path
from typing import Any

from app.config import Settings, settings as default_settings
from app.ml.cleaner import compute_sha256
from app.ml.features import SUPPORTED_TARGETS


def get_process_rss_mb() -> float | None:
    """Best-effort cross-platform current process RSS in megabytes."""
    try:
        if sys.platform == "win32":
            import ctypes
            from ctypes import wintypes

            class PROCESS_MEMORY_COUNTERS(ctypes.Structure):
                _fields_ = [
                    ("cb", wintypes.DWORD),
                    ("PageFaultCount", wintypes.DWORD),
                    ("PeakWorkingSetSize", ctypes.c_size_t),
                    ("WorkingSetSize", ctypes.c_size_t),
                    ("QuotaPeakPagedPoolUsage", ctypes.c_size_t),
                    ("QuotaPagedPoolUsage", ctypes.c_size_t),
                    ("QuotaPeakNonPagedPoolUsage", ctypes.c_size_t),
                    ("QuotaNonPagedPoolUsage", ctypes.c_size_t),
                    ("PagefileUsage", ctypes.c_size_t),
                    ("PeakPagefileUsage", ctypes.c_size_t),
                ]

            counters = PROCESS_MEMORY_COUNTERS()
            counters.cb = ctypes.sizeof(counters)
            handle = ctypes.windll.kernel32.GetCurrentProcess()
            psapi = ctypes.WinDLL("psapi")
            if psapi.GetProcessMemoryInfo(handle, ctypes.byref(counters), counters.cb):
                return round(counters.WorkingSetSize / (1024 * 1024), 2)
        else:
            import resource

            rss_kb = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
            # macOS returns bytes, Linux returns kilobytes
            divisor = (1024 * 1024) if sys.platform == "darwin" else 1024
            return round(rss_kb / divisor, 2)
    except Exception:
        pass
    return None


def check_ml_readiness(
    app_settings: Settings = default_settings,
    verify_sha256: bool = False,
) -> dict[str, Any]:
    """Inspect model_card.json, serialized artifacts, cleaned CSV, and anomaly summary."""
    models_dir: Path = app_settings.models_dir
    cleaned_csv = app_settings.data_dir / "processed" / "global_weather_cleaned_v1.csv"
    anomaly_summary = app_settings.reports_dir / "anomaly_summary.json"
    card_path = models_dir / "model_card.json"

    missing_artifacts: list[str] = []
    sha_mismatches: list[str] = []
    models_loaded: list[str] = []
    model_version: str | None = None
    eligible_cities_count = 0

    if not card_path.is_file():
        missing_artifacts.append("model_card.json")
    else:
        card = json.loads(card_path.read_text(encoding="utf-8"))
        model_version = card.get("model_version")
        eligible_cities_count = int(card.get("eligible_cities_count", 0))
        by_target = card.get("models_by_target", {})
        for target in SUPPORTED_TARGETS:
            info = by_target.get(target)
            if not info:
                missing_artifacts.append(f"forecaster_{target}_24h.joblib")
                continue
            artifact_file = str(info.get("artifact_file") or f"forecaster_{target}_24h.joblib")
            artifact_path = models_dir / artifact_file
            if not artifact_path.is_file():
                missing_artifacts.append(artifact_file)
                continue
            if verify_sha256 and info.get("artifact_sha256"):
                actual_sha = compute_sha256(artifact_path)
                if actual_sha != info["artifact_sha256"]:
                    sha_mismatches.append(artifact_file)
            models_loaded.append(f"{target}:{info['selected_model']}")

    iforest_path = models_dir / "anomaly_isolation_forest.joblib"
    iforest_ready = iforest_path.is_file()
    if not iforest_ready:
        missing_artifacts.append("anomaly_isolation_forest.joblib")

    dataset_ready = cleaned_csv.is_file()
    if not dataset_ready:
        missing_artifacts.append("global_weather_cleaned_v1.csv")

    dataset_mb = round(cleaned_csv.stat().st_size / (1024 * 1024), 2) if dataset_ready else 0.0
    version_match = (
        model_version == app_settings.expected_model_version if model_version is not None else False
    )

    return {
        "models_loaded": models_loaded,
        "model_version": model_version,
        "expected_model_version": app_settings.expected_model_version,
        "version_match": version_match,
        "eligible_cities_count": eligible_cities_count,
        "isolation_forest_ready": iforest_ready,
        "anomaly_summary_ready": anomaly_summary.is_file(),
        "dataset_ready": dataset_ready,
        "cleaned_dataset_mb": dataset_mb,
        "artifact_files_ok": len(missing_artifacts) == 0 and len(sha_mismatches) == 0,
        "missing_artifacts": missing_artifacts,
        "sha_mismatches": sha_mismatches,
        "process_rss_mb": get_process_rss_mb(),
        "internal_auth_configured": bool(app_settings.internal_service_token.strip()),
        "models_dir": str(models_dir),
        "pid": os.getpid(),
    }
