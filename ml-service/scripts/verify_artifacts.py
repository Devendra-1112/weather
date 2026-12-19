"""Stand-alone production readiness verification for serialized ML artifacts and datasets."""

from __future__ import annotations

import json
import sys
from pathlib import Path

ML_ROOT = Path(__file__).resolve().parents[1]
if str(ML_ROOT) not in sys.path:
    sys.path.insert(0, str(ML_ROOT))

import joblib  # noqa: E402

from app.config import settings  # noqa: E402
from app.ml.readiness import check_ml_readiness  # noqa: E402


def main() -> int:
    report = check_ml_readiness(settings, verify_sha256=True)

    # Verify every .joblib artifact loads cleanly into memory
    load_errors: list[str] = []
    for joblib_path in sorted(settings.models_dir.glob("*.joblib")):
        try:
            joblib.load(joblib_path)
        except Exception as exc:  # pragma: no cover
            load_errors.append(f"{joblib_path.name}: {exc}")

    report["joblib_load_errors"] = load_errors
    print(json.dumps(report, indent=2))

    ok = (
        report["artifact_files_ok"]
        and report["version_match"]
        and report["anomaly_summary_ready"]
        and len(load_errors) == 0
    )
    return 0 if ok else 1


if __name__ == "__main__":
    raise SystemExit(main())
