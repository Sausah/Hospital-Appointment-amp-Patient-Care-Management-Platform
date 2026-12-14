from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Protocol


@dataclass(frozen=True)
class ProviderResult:
    text: str
    provider: str
    model: str
    proposed_tool: dict[str, Any] | None = None
    tokens_used: int = 0


@dataclass(frozen=True)
class ProviderContext:
    user_role: str
    prompt_version: str
    system_prompt: str
    user_message: str
    citations: list[dict[str, Any]] = field(default_factory=list)
    available_tools: list[str] = field(default_factory=list)


class LLMProvider(Protocol):
    name: str
    model: str

    def generate(self, ctx: ProviderContext) -> ProviderResult: ...
