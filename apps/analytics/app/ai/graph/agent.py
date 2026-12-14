from __future__ import annotations

from typing import Any, TypedDict

import httpx
from langgraph.graph import END, StateGraph

from app.ai.prompts.registry import get_system_prompt
from app.ai.providers.base import LLMProvider, ProviderContext
from app.ai.rag.pipeline import retrieve_authorized_context
from app.ai.security.guardrails import check_model_output, check_user_input
from app.ai.tools.mcp_tools import is_tool_authorized, list_tools_for_role
from app.core.auth import AuthUser
from app.db.repository import AnalyticsRepository


class AgentState(TypedDict, total=False):
    user: AuthUser
    message: str
    patient_id: str | None
    conversation_id: str
    prompt_version: str
    system_prompt: str
    blocked: bool
    block_reason: str | None
    citations: list[dict[str, Any]]
    response_text: str
    provider_name: str
    model_name: str
    proposed_tool: dict[str, Any] | None
    approval_record: dict[str, Any] | None
    assistant_message_id: str


def run_medicore_agent(
    *,
    repo: AnalyticsRepository,
    provider: LLMProvider,
    user: AuthUser,
    message: str,
    conversation_id: str | None = None,
    patient_id: str | None = None,
    prompt_version: str = "v1",
    ai_enabled: bool = True,
) -> AgentState:
    conv_id = repo.create_or_get_conversation(
        user_id=user.user_id,
        conversation_id=conversation_id,
        patient_id=patient_id,
        title=message[:80],
    )
    repo.append_message(conversation_id=conv_id, sender="USER", content=message)

    if not ai_enabled:
        degraded_text = (
            "MediCore AI Assistant is currently in graceful degradation mode (AI_ENABLED=false). "
            "Core clinical, scheduling, lab, and billing operations remain fully available."
        )
        msg_id = repo.append_message(
            conversation_id=conv_id,
            sender="ASSISTANT",
            content=degraded_text,
            prompt_version=prompt_version,
            provider="degraded_fallback",
            model="none",
        )
        return {
            "conversation_id": conv_id,
            "assistant_message_id": msg_id,
            "response_text": degraded_text,
            "citations": [],
            "blocked": False,
            "block_reason": "AI_DISABLED_GRACEFUL_DEGRADATION",
            "provider_name": "degraded_fallback",
            "model_name": "none",
            "approval_record": None,
        }

    resolved_version, system_prompt = get_system_prompt(prompt_version)

    def security_gate(state: AgentState) -> AgentState:
        check = check_user_input(state["message"])
        if not check.allowed:
            return {
                "blocked": True,
                "block_reason": check.reason_code,
                "response_text": check.safe_message or "Request blocked.",
                "citations": [],
                "provider_name": "guardrail",
                "model_name": "policy-v1",
            }
        return {"blocked": False, "block_reason": None}

    def route_after_security(state: AgentState) -> str:
        return "persist" if state.get("blocked") else "rag_retrieve"

    def rag_retrieve(state: AgentState) -> AgentState:
        citations = retrieve_authorized_context(
            repo=repo,
            user=state["user"],
            query=state["message"],
            patient_id=state.get("patient_id"),
            top_k=4,
        )
        return {"citations": citations}

    def generate_node(state: AgentState) -> AgentState:
        allowed_tool_names = [t["name"] for t in list_tools_for_role(state["user"].role)]
        try:
            res = provider.generate(
                ProviderContext(
                    user_role=state["user"].role,
                    prompt_version=state["prompt_version"],
                    system_prompt=state["system_prompt"],
                    user_message=state["message"],
                    citations=state.get("citations", []),
                    available_tools=allowed_tool_names,
                )
            )
            proposed = res.proposed_tool
            if proposed and not is_tool_authorized(proposed["toolName"], state["user"].role):
                proposed = None

            return {
                "response_text": res.text,
                "provider_name": res.provider,
                "model_name": res.model,
                "proposed_tool": proposed,
            }
        except (TimeoutError, RuntimeError, httpx.HTTPError, ValueError):
            return {
                "response_text": (
                    "The AI provider timed out or was temporarily unavailable. "
                    "Please retry or use standard MediCore workflows."
                ),
                "provider_name": "degraded_fallback",
                "model_name": "timeout_fallback",
                "proposed_tool": None,
                "block_reason": "PROVIDER_FALLBACK",
            }

    def output_safety_guard(state: AgentState) -> AgentState:
        out_check = check_model_output(state.get("response_text", ""))
        if not out_check.allowed:
            return {
                "blocked": True,
                "block_reason": out_check.reason_code,
                "response_text": out_check.safe_message or "Filtered by clinical safety policy.",
                "proposed_tool": None,
            }
        return {}

    def persist_and_respond(state: AgentState) -> AgentState:
        msg_id = repo.append_message(
            conversation_id=state["conversation_id"],
            sender="ASSISTANT",
            content=state["response_text"],
            prompt_version=state["prompt_version"],
            provider=state.get("provider_name"),
            model=state.get("model_name"),
            citations=state.get("citations", []),
        )
        approval = None
        proposed = state.get("proposed_tool")
        if proposed:
            approval = repo.create_tool_approval(
                message_id=msg_id,
                requested_by_id=state["user"].user_id,
                tool_name=proposed["toolName"],
                tool_args=proposed["toolArgs"],
            )
        return {"assistant_message_id": msg_id, "approval_record": approval}

    graph = StateGraph(AgentState)
    graph.add_node("security_gate", security_gate)
    graph.add_node("rag_retrieve", rag_retrieve)
    graph.add_node("generate", generate_node)
    graph.add_node("output_safety_guard", output_safety_guard)
    graph.add_node("persist", persist_and_respond)

    graph.set_entry_point("security_gate")
    graph.add_conditional_edges(
        "security_gate",
        route_after_security,
        {"persist": "persist", "rag_retrieve": "rag_retrieve"},
    )
    graph.add_edge("rag_retrieve", "generate")
    graph.add_edge("generate", "output_safety_guard")
    graph.add_edge("output_safety_guard", "persist")
    graph.add_edge("persist", END)

    compiled = graph.compile()
    initial_state: AgentState = {
        "user": user,
        "message": message,
        "patient_id": patient_id,
        "conversation_id": conv_id,
        "prompt_version": resolved_version,
        "system_prompt": system_prompt,
    }
    return compiled.invoke(initial_state)
