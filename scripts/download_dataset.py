"""Acquire the Global Weather Repository dataset into data/raw without modification.

Supports:
1. Official `kagglehub` SDK (`dataset_download(..., path="GlobalWeatherRepository.csv")`),
   which respects local Kaggle credentials if configured and supports public datasets.
2. Direct Kaggle REST API v1 download when credentials are provided via
   KAGGLE_API_TOKEN, KAGGLE_USERNAME/KAGGLE_KEY, or ~/.kaggle/kaggle.json.
3. Copying a manually provided local CSV unmodified via `--local-path`.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import shutil
import zipfile
from datetime import datetime, timezone
from pathlib import Path

import httpx
from dotenv import load_dotenv

DATASET_SLUG = "nelgiriyewithana/global-weather-repository"
KAGGLE_DOWNLOAD_URL = f"https://www.kaggle.com/api/v1/datasets/download/{DATASET_SLUG}"
EXPECTED_CSV_NAME = "GlobalWeatherRepository.csv"
MIN_VALID_ARCHIVE_BYTES = 1024


def _repo_root() -> Path:
    return Path(__file__).resolve().parents[1]


def _load_kaggle_credentials() -> tuple[tuple[str, str] | None, str | None]:
    """Load Kaggle credentials from env/.env or ~/.kaggle without exposing secrets."""
    load_dotenv(_repo_root() / ".env", override=False)

    token = os.getenv("KAGGLE_API_TOKEN", "").strip()
    if token:
        return None, token

    username = os.getenv("KAGGLE_USERNAME", "").strip()
    key = os.getenv("KAGGLE_KEY", "").strip()
    if username and key:
        return (username, key), None

    for candidate in (
        Path.home() / ".kaggle" / "kaggle.json",
        Path.home() / ".config" / "kaggle" / "kaggle.json",
    ):
        if candidate.is_file():
            try:
                payload = json.loads(candidate.read_text(encoding="utf-8"))
                u = str(payload.get("username", "")).strip()
                k = str(payload.get("key", "")).strip()
                if u and k:
                    return (u, k), None
            except (OSError, json.JSONDecodeError):
                continue

    return None, None


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def write_manifest(target_csv: Path, source: str, auth_mode: str) -> Path:
    manifest_path = target_csv.parent / "dataset_manifest.json"
    size_bytes = target_csv.stat().st_size
    sha256 = sha256_file(target_csv)
    manifest = {
        "dataset": DATASET_SLUG,
        "source": source,
        "auth_mode": auth_mode,
        "filename": target_csv.name,
        "size_bytes": size_bytes,
        "sha256": sha256,
        "recorded_at_utc": datetime.now(timezone.utc).isoformat(),
    }
    manifest_path.write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    return manifest_path


def _download_via_kagglehub(target_csv: Path, force: bool) -> Path | None:
    try:
        import kagglehub
    except ImportError:
        return None

    cached = Path(
        kagglehub.dataset_download(
            DATASET_SLUG,
            path=EXPECTED_CSV_NAME,
            force_download=force,
        )
    )
    if not cached.is_file() or cached.stat().st_size < MIN_VALID_ARCHIVE_BYTES:
        return None

    shutil.copy2(cached, target_csv)
    return write_manifest(target_csv, f"kagglehub://{DATASET_SLUG}/{EXPECTED_CSV_NAME}", "kagglehub_sdk")


def download_dataset(force: bool = False, local_source: Path | None = None) -> Path:
    raw_dir = _repo_root() / "data" / "raw"
    raw_dir.mkdir(parents=True, exist_ok=True)
    target_csv = raw_dir / EXPECTED_CSV_NAME
    temp_zip = raw_dir / "global-weather-repository.zip.tmp"

    if local_source is not None:
        if not local_source.is_file():
            raise FileNotFoundError(f"Provided local CSV does not exist: {local_source}")
        if target_csv.exists() and not force:
            raise FileExistsError(f"{target_csv} already exists. Pass --force to replace it.")
        shutil.copy2(local_source, target_csv)
        manifest_path = write_manifest(target_csv, str(local_source), "local_copy_preserved")
        print(f"Copied unmodified CSV to {target_csv}; manifest written to {manifest_path}.")
        return target_csv

    if target_csv.exists() and not force:
        manifest_path = write_manifest(target_csv, "local_existing", "preserved")
        print(f"Preserving existing dataset at {target_csv}; manifest updated at {manifest_path}.")
        return target_csv

    basic_auth, bearer_token = _load_kaggle_credentials()

    if basic_auth or bearer_token:
        headers = {"Authorization": f"Bearer {bearer_token}"} if bearer_token else {}
        auth_mode = "kaggle_bearer_token" if bearer_token else "kaggle_basic_auth"
        print(f"Downloading {DATASET_SLUG} via {auth_mode}...")
        try:
            with httpx.Client(follow_redirects=True, timeout=180.0) as client:
                with client.stream("GET", KAGGLE_DOWNLOAD_URL, auth=basic_auth, headers=headers) as resp:
                    if resp.status_code in (401, 403):
                        raise RuntimeError(
                            f"Kaggle API rejected credentials with HTTP {resp.status_code}."
                        )
                    resp.raise_for_status()
                    with temp_zip.open("wb") as out_file:
                        for chunk in resp.iter_bytes(chunk_size=1024 * 256):
                            out_file.write(chunk)

            if temp_zip.stat().st_size < MIN_VALID_ARCHIVE_BYTES:
                raise RuntimeError("Kaggle returned an unexpectedly small archive (<1KB).")

            with zipfile.ZipFile(temp_zip, "r") as zf:
                csv_candidates = [m for m in zf.namelist() if m.endswith(".csv")]
                if not csv_candidates:
                    raise RuntimeError(f"No CSV file found inside archive: {zf.namelist()}")
                chosen = EXPECTED_CSV_NAME if EXPECTED_CSV_NAME in csv_candidates else csv_candidates[0]
                with zf.open(chosen, "r") as src, target_csv.open("wb") as dst:
                    while True:
                        buf = src.read(1024 * 1024)
                        if not buf:
                            break
                        dst.write(buf)
        finally:
            if temp_zip.exists():
                temp_zip.unlink()

        manifest_path = write_manifest(target_csv, KAGGLE_DOWNLOAD_URL, auth_mode)
        print(f"Saved unmodified CSV to {target_csv}; manifest written to {manifest_path}.")
        return target_csv

    # Fallback / public dataset path via official KaggleHub SDK
    manifest_path = _download_via_kagglehub(target_csv, force=force)
    if manifest_path is not None:
        print(f"Saved unmodified CSV to {target_csv}; manifest written to {manifest_path}.")
        return target_csv

    raise RuntimeError(
        "Unable to download GlobalWeatherRepository.csv. Configure Kaggle credentials in "
        "~/.kaggle/kaggle.json or .env (KAGGLE_USERNAME/KAGGLE_KEY or KAGGLE_API_TOKEN), "
        "or pass --local-path <csv_path>."
    )


def main() -> None:
    parser = argparse.ArgumentParser(description="Acquire GlobalWeatherRepository.csv cleanly.")
    parser.add_argument("--force", action="store_true", help="Overwrite existing raw CSV if present.")
    parser.add_argument(
        "--local-path",
        type=Path,
        default=None,
        help="Optional local path to copy an already-downloaded GlobalWeatherRepository.csv unmodified.",
    )
    args = parser.parse_args()
    download_dataset(force=args.force, local_source=args.local_path)


if __name__ == "__main__":
    main()
