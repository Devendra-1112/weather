from fastapi.testclient import TestClient

from app.ai.llm_provider import ConfigurableLLMProvider
from app.config import Settings
from app.main import app

client = TestClient(app)


def test_health_endpoint_without_llm_key() -> None:
    response = client.get("/health")
    assert response.status_code == 200
    payload = response.json()
    assert payload["success"] is True
    assert payload["service"] == "climatecast-ml-service"
    assert payload["python"]["pointer_bits"] == 64
    assert payload["python"]["version"].startswith("3.12.")
    assert payload["ai"]["configured_provider"] == "gemini"
    assert payload["ai"]["configured_model"] == "gemini-2.5-flash"
    assert payload["ai"]["deterministic_fallback_enabled"] is True
    assert isinstance(payload["ml"]["models_loaded"], list)
    assert isinstance(payload["ml"]["dataset_ready"], bool)


def test_gemini_env_var_resolution_and_placeholder_guard() -> None:
    placeholder_cfg = Settings(
        llm_provider="gemini",
        gemini_api_key="YOUR_ACTUAL_GEMINI_API_KEY",
        gemini_model="gemini-2.5-flash",
    )
    placeholder_status = ConfigurableLLMProvider(placeholder_cfg).status()
    assert placeholder_status.api_key_configured is False
    assert placeholder_status.active_mode == "deterministic_fallback"

    configured_cfg = Settings(
        llm_provider="gemini",
        gemini_api_key="test-non-placeholder-token-value",
        gemini_model="gemini-2.5-flash",
    )
    configured_status = ConfigurableLLMProvider(configured_cfg).status()
    assert configured_status.api_key_configured is True
    assert configured_status.configured_model == "gemini-2.5-flash"
    assert configured_status.active_mode == "gemini_api"


def test_internal_service_token_middleware_enforced_when_configured(monkeypatch) -> None:
    monkeypatch.setattr("app.main.settings.internal_service_token", "prod-shared-secret")

    # /health stays readable for Render platform readiness probes
    health_res = client.get("/health")
    assert health_res.status_code == 200
    assert health_res.json()["ml"]["internal_auth_configured"] is True

    # Missing or wrong X-Internal-Token rejected on /api/v1/ml/* and /internal/*
    denied_ml = client.get("/api/v1/ml/status")
    assert denied_ml.status_code == 401
    assert denied_ml.json()["error"]["code"] == "UNAUTHORIZED_INTERNAL_CALL"

    denied_ai = client.get("/internal/ai/status")
    assert denied_ai.status_code == 401

    allowed_ai = client.get("/internal/ai/status", headers={"X-Internal-Token": "prod-shared-secret"})
    assert allowed_ai.status_code == 200
