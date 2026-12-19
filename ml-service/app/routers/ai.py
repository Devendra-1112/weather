from __future__ import annotations

from fastapi import APIRouter, Query

from app.ai.gemini_client import GeminiClient, GeminiClientError
from app.ai.llm_provider import create_llm_provider
from app.ai.orchestrator import WeatherAiOrchestrator
from app.config import settings
from app.schemas.ai import AiChatRequest, AiChatResponse

router = APIRouter(prefix="/internal/ai", tags=["ai"])


@router.get("/status")
async def ai_provider_status(verify_remote: bool = Query(default=False)) -> dict[str, object]:
    status = create_llm_provider(settings).status()
    result: dict[str, object] = {
        "configured_provider": status.configured_provider,
        "configured_model": status.configured_model,
        "api_key_configured": status.api_key_configured,
        "deterministic_fallback_enabled": status.deterministic_fallback_enabled,
        "active_mode": status.active_mode,
    }

    if verify_remote:
        client = GeminiClient(app_settings=settings)
        try:
            remote_info = await client.verify_model_available()
            result["remote_model_verification"] = remote_info
        except GeminiClientError as exc:
            result["remote_model_verification"] = {
                "available": False,
                "error_code": exc.code,
                "message": str(exc),
            }

    return result


@router.post("/chat", response_model=AiChatResponse)
async def ai_chat(request: AiChatRequest) -> AiChatResponse:
    orchestrator = WeatherAiOrchestrator(app_settings=settings)
    return await orchestrator.chat(request)
