from __future__ import annotations

import re
import time

import httpx

from app.ai.providers.base import LLMProvider, ProviderContext, ProviderResult


class MockDeterministicProvider:
    """Deterministic zero-network provider for tests and local evaluation."""

    name = "mock_deterministic"
    model = "medicore-mock-v1"

    def generate(self, ctx: ProviderContext) -> ProviderResult:
        lower = ctx.user_message.lower()

        # Detect booking / incident proposal intent for HITL verification
        if "book" in lower and "appointment" in lower and "propose_appointment_booking" in ctx.available_tools:
            date_match = re.search(r"\d{4}-\d{2}-\d{2}", ctx.user_message)
            date_str = date_match.group(0) if date_match else "2026-12-22"
            return ProviderResult(
                text=(
                    f"I have prepared an appointment booking proposal for {date_str}. "
                    "Because scheduling modifies hospital records, human approval is required before execution."
                ),
                provider=self.name,
                model=self.model,
                proposed_tool={
                    "toolName": "propose_appointment_booking",
                    "toolArgs": {
                        "requestedDate": date_str,
                        "department": "Cardiology",
                        "reason": "Administrative scheduling request",
                    },
                },
                tokens_used=64,
            )

        if "incident" in lower and "report" in lower and "propose_incident_report" in ctx.available_tools:
            return ProviderResult(
                text=(
                    "I have drafted an operational incident report for human confirmation before submission."
                ),
                provider=self.name,
                model=self.model,
                proposed_tool={
                    "toolName": "propose_incident_report",
                    "toolArgs": {
                        "category": "SYSTEM",
                        "severity": "MEDIUM",
                        "title": "AI-assisted operational incident draft",
                    },
                },
                tokens_used=48,
            )

        if ctx.citations:
            top = ctx.citations[0]
            return ProviderResult(
                text=(
                    f"Based on authorized MediCore policy [{top['title']}]: {top['content']} "
                    "(Administrative reference only; consult a licensed clinician for clinical decisions.)"
                ),
                provider=self.name,
                model=self.model,
                tokens_used=72,
            )

        return ProviderResult(
            text=(
                f"MediCore Assistant ({ctx.prompt_version}) ready for role {ctx.user_role}. "
                "No authorized knowledge-base excerpt matched directly; I can help with scheduling, "
                "operational KPIs, or summarizing existing consented records without issuing diagnoses."
            ),
            provider=self.name,
            model=self.model,
            tokens_used=45,
        )


class OpenAICompatibleProvider:
    """Timeout + bounded-retry provider adapter for external OpenAI-compatible APIs."""

    name = "openai_compatible"

    def __init__(
        self,
        api_key: str,
        base_url: str = "https://api.openai.com/v1",
        model: str = "gpt-4o-mini",
        timeout_seconds: int = 15,
        max_retries: int = 2,
    ) -> None:
        self.api_key = api_key
        self.base_url = base_url.rstrip("/")
        self.model = model
        self.timeout_seconds = timeout_seconds
        self.max_retries = max_retries

    def generate(self, ctx: ProviderContext) -> ProviderResult:
        context_block = "\n".join(
            f"- [{c['title']} #{c['chunkIndex']}]: {c['content']}" for c in ctx.citations
        )
        payload = {
            "model": self.model,
            "temperature": 0.1,
            "messages": [
                {"role": "system", "content": ctx.system_prompt},
                {
                    "role": "user",
                    "content": f"Authorized Context:\n{context_block or 'None'}\n\nUser Query:\n{ctx.user_message}",
                },
            ],
        }
        headers = {"Authorization": f"Bearer {self.api_key}"}

        last_exc: Exception | None = None
        for attempt in range(self.max_retries + 1):
            try:
                with httpx.Client(timeout=float(self.timeout_seconds)) as client:
                    resp = client.post(f"{self.base_url}/chat/completions", json=payload, headers=headers)
                    resp.raise_for_status()
                    data = resp.json()
                    text = data["choices"][0]["message"]["content"]
                    return ProviderResult(text=text, provider=self.name, model=self.model)
            except (httpx.HTTPError, TimeoutError, KeyError, ValueError) as exc:
                last_exc = exc
                if attempt < self.max_retries:
                    time.sleep(0.2 * (attempt + 1))

        raise RuntimeError(f"LLM provider failed after retries: {last_exc}")


def build_provider(provider_name: str, api_key: str = "", timeout_seconds: int = 15, max_retries: int = 2) -> LLMProvider:
    if provider_name == "openai_compatible" and api_key:
        return OpenAICompatibleProvider(
            api_key=api_key, timeout_seconds=timeout_seconds, max_retries=max_retries
        )
    return MockDeterministicProvider()
