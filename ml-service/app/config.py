from pathlib import Path
from typing import Literal

from pydantic_settings import BaseSettings, SettingsConfigDict

_ROOT_ENV = Path(__file__).resolve().parents[2] / ".env"
_LOCAL_ENV = Path(__file__).resolve().parents[1] / ".env"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(_ROOT_ENV, _LOCAL_ENV),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    ml_host: str = "127.0.0.1"
    ml_port: int = 8000
    environment: Literal["development", "test", "production"] = "development"
    backend_api_base_url: str = "http://127.0.0.1:4000/api/v1"
    weather_cache_ttl_seconds: int = 900
    request_timeout_seconds: float = 15.0

    open_meteo_forecast_url: str = "https://api.open-meteo.com/v1/forecast"
    open_meteo_archive_url: str = "https://archive-api.open-meteo.com/v1/archive"
    open_meteo_cache_dir: Path = Path(__file__).resolve().parents[1] / ".cache"

    # Configurable LLM provider abstraction (defaults to Gemini, no API key required for setup)
    llm_provider: Literal["gemini", "openai", "anthropic", "ollama", "deterministic"] = "gemini"
    gemini_api_key: str = ""
    gemini_model: str = "gemini-2.5-flash"
    gemini_api_base_url: str = "https://generativelanguage.googleapis.com/v1beta"
    llm_model: str = "gemini-2.5-flash"
    llm_api_key: str = ""
    llm_base_url: str = ""
    llm_allow_deterministic_fallback: bool = True

    models_dir: Path = Path(__file__).resolve().parents[2] / "models"
    data_dir: Path = Path(__file__).resolve().parents[2] / "data"
    reports_dir: Path = Path(__file__).resolve().parents[2] / "reports"
    expected_model_version: str = "v1.0.0"
    internal_service_token: str = ""

    @property
    def resolved_llm_api_key(self) -> str:
        raw = (
            self.gemini_api_key or self.llm_api_key
            if self.llm_provider == "gemini"
            else self.llm_api_key
        ).strip()
        if raw.upper().startswith("YOUR_"):
            return ""
        return raw

    @property
    def resolved_llm_model(self) -> str:
        if self.llm_provider == "gemini":
            return (self.gemini_model or self.llm_model).strip() or "gemini-2.5-flash"
        return self.llm_model.strip()


settings = Settings()
