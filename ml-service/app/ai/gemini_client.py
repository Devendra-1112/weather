"""Google Gemini v1beta REST client with function calling, retries, and secret safety."""

from __future__ import annotations

import asyncio
from dataclasses import dataclass
from typing import Any

import httpx

from app.config import Settings, settings


class GeminiClientError(RuntimeError):
    """Sanitized Gemini API error that never leaks credentials."""

    def __init__(self, message: str, code: str, status_code: int | None = None) -> None:
        super().__init__(message)
        self.code = code
        self.status_code = status_code


@dataclass(frozen=True)
class GeminiFunctionCall:
    name: str
    args: dict[str, Any]


@dataclass(frozen=True)
class GeminiTurnResult:
    text: str | None
    function_calls: list[GeminiFunctionCall]
    raw_model_content: dict[str, Any]
    finish_reason: str | None


class GeminiClient:
    """Async Gemini v1beta client using header auth (x-goog-api-key)."""

    _RETRYABLE_STATUSES = {429, 502, 503, 504}

    def __init__(
        self,
        api_key: str | None = None,
        model: str | None = None,
        base_url: str | None = None,
        timeout_seconds: float | None = None,
        transport: httpx.AsyncBaseTransport | None = None,
        app_settings: Settings = settings,
    ) -> None:
        self._api_key = (api_key if api_key is not None else app_settings.resolved_llm_api_key).strip()
        self.model = (model if model is not None else app_settings.resolved_llm_model).strip()
        self._base_url = (base_url or app_settings.gemini_api_base_url).rstrip("/")
        self._timeout = timeout_seconds or app_settings.request_timeout_seconds
        self._transport = transport

    def is_configured(self) -> bool:
        return bool(self._api_key) and not self._api_key.upper().startswith("YOUR_")

    def _headers(self) -> dict[str, str]:
        return {
            "Content-Type": "application/json",
            "x-goog-api-key": self._api_key,
        }

    async def verify_model_available(self, model_name: str | None = None) -> dict[str, Any]:
        """Check model metadata via Gemini GET /models/{model}."""
        if not self.is_configured():
            raise GeminiClientError(
                "GEMINI_API_KEY is not configured.",
                code="GEMINI_KEY_MISSING",
                status_code=401,
            )

        target_model = (model_name or self.model).strip()
        url = f"{self._base_url}/models/{target_model}"
        data = await self._request_json("GET", url, max_retries=1)
        return {
            "available": True,
            "name": data.get("name", target_model),
            "displayName": data.get("displayName"),
            "supportedGenerationMethods": data.get("supportedGenerationMethods", []),
        }

    async def generate_content(
        self,
        contents: list[dict[str, Any]],
        system_instruction: str,
        function_declarations: list[dict[str, Any]],
        temperature: float = 0.1,
    ) -> GeminiTurnResult:
        if not self.is_configured():
            raise GeminiClientError(
                "GEMINI_API_KEY is missing or placeholder.",
                code="GEMINI_KEY_MISSING",
                status_code=401,
            )

        url = f"{self._base_url}/models/{self.model}:generateContent"
        body: dict[str, Any] = {
            "contents": contents,
            "systemInstruction": {"parts": [{"text": system_instruction}]},
            "generationConfig": {
                "temperature": temperature,
            },
        }
        if function_declarations:
            body["tools"] = [{"functionDeclarations": function_declarations}]
            body["toolConfig"] = {"functionCallingConfig": {"mode": "AUTO"}}

        data = await self._request_json("POST", url, json_body=body, max_retries=2)

        candidates = data.get("candidates") or []
        if not candidates:
            raise GeminiClientError(
                "Gemini API returned no candidates.",
                code="GEMINI_EMPTY_RESPONSE",
                status_code=502,
            )

        candidate = candidates[0]
        content = candidate.get("content") or {"role": "model", "parts": []}
        parts = content.get("parts") or []

        text_chunks: list[str] = []
        function_calls: list[GeminiFunctionCall] = []

        for part in parts:
            if isinstance(part, dict):
                if "text" in part and isinstance(part["text"], str):
                    text_chunks.append(part["text"])
                if "functionCall" in part and isinstance(part["functionCall"], dict):
                    fc = part["functionCall"]
                    name = str(fc.get("name", "")).strip()
                    args = fc.get("args") if isinstance(fc.get("args"), dict) else {}
                    if name:
                        function_calls.append(GeminiFunctionCall(name=name, args=args))

        combined_text = "\n".join(text_chunks).strip() if text_chunks else None
        return GeminiTurnResult(
            text=combined_text,
            function_calls=function_calls,
            raw_model_content=content,
            finish_reason=candidate.get("finishReason"),
        )

    async def _request_json(
        self,
        method: str,
        url: str,
        json_body: dict[str, Any] | None = None,
        max_retries: int = 2,
    ) -> dict[str, Any]:
        last_exc: Exception | None = None

        async with httpx.AsyncClient(timeout=self._timeout, transport=self._transport) as client:
            for attempt in range(max_retries + 1):
                try:
                    resp = await client.request(
                        method=method,
                        url=url,
                        headers=self._headers(),
                        json=json_body,
                    )
                    if resp.status_code in self._RETRYABLE_STATUSES and attempt < max_retries:
                        await asyncio.sleep(0.25 * (2**attempt))
                        continue

                    if resp.status_code in (401, 403):
                        raise GeminiClientError(
                            "Gemini API key was rejected or lacks permission.",
                            code="GEMINI_INVALID_KEY",
                            status_code=resp.status_code,
                        )
                    if resp.status_code == 404:
                        raise GeminiClientError(
                            f"Configured Gemini model '{self.model}' was not found or is unavailable.",
                            code="GEMINI_MODEL_UNAVAILABLE",
                            status_code=404,
                        )
                    if resp.status_code == 429:
                        raise GeminiClientError(
                            "Gemini API rate limit or quota exhausted.",
                            code="GEMINI_RATE_LIMITED",
                            status_code=429,
                        )
                    if resp.status_code >= 400:
                        raise GeminiClientError(
                            f"Gemini API request failed with HTTP {resp.status_code}.",
                            code="GEMINI_UPSTREAM_ERROR",
                            status_code=resp.status_code,
                        )

                    return resp.json()
                except GeminiClientError:
                    raise
                except httpx.TimeoutException as exc:
                    last_exc = exc
                    if attempt < max_retries:
                        await asyncio.sleep(0.25 * (2**attempt))
                        continue
                    raise GeminiClientError(
                        "Gemini API request timed out.",
                        code="GEMINI_TIMEOUT",
                        status_code=504,
                    ) from exc
                except httpx.HTTPError as exc:
                    last_exc = exc
                    if attempt < max_retries:
                        await asyncio.sleep(0.25 * (2**attempt))
                        continue
                    raise GeminiClientError(
                        f"Gemini API network error: {type(exc).__name__}",
                        code="GEMINI_NETWORK_ERROR",
                        status_code=502,
                    ) from exc

        raise GeminiClientError(
            f"Gemini API request failed after retries: {last_exc}",
            code="GEMINI_UPSTREAM_ERROR",
            status_code=502,
        )
