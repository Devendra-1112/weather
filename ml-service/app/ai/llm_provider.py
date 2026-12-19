from dataclasses import dataclass
from typing import Protocol

from app.config import Settings, settings


@dataclass(frozen=True)
class LLMProviderStatus:
    configured_provider: str
    configured_model: str
    api_key_configured: bool
    deterministic_fallback_enabled: bool
    active_mode: str


class LLMProvider(Protocol):
    """Protocol for configurable LLM backends (Phase 5 expands tool-calling methods)."""

    name: str

    def status(self) -> LLMProviderStatus:
        ...


class ConfigurableLLMProvider:
    """Provider abstraction defaulting to Gemini with safe zero-key fallback."""

    def __init__(self, app_settings: Settings) -> None:
        self._settings = app_settings
        self.name = app_settings.llm_provider

    def status(self) -> LLMProviderStatus:
        provider = self._settings.llm_provider
        has_key = bool(self._settings.resolved_llm_api_key)

        if provider == "deterministic":
            active_mode = "deterministic"
        elif provider == "ollama":
            active_mode = "ollama_local" if self._settings.llm_base_url else "deterministic_fallback"
        elif has_key:
            active_mode = f"{provider}_api"
        elif self._settings.llm_allow_deterministic_fallback:
            active_mode = "deterministic_fallback"
        else:
            active_mode = "unconfigured_key_required"

        return LLMProviderStatus(
            configured_provider=provider,
            configured_model=self._settings.resolved_llm_model,
            api_key_configured=has_key,
            deterministic_fallback_enabled=self._settings.llm_allow_deterministic_fallback,
            active_mode=active_mode,
        )


def create_llm_provider(app_settings: Settings | None = None) -> ConfigurableLLMProvider:
    return ConfigurableLLMProvider(app_settings or settings)
