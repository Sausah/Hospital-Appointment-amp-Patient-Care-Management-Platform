from __future__ import annotations

import json
from typing import Annotated, Any

import httpx
from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from app.ai.graph.agent import run_medicore_agent
from app.ai.providers.adapters import build_provider
from app.ai.providers.base import LLMProvider
from app.ai.rag.pipeline import ingest_document, retrieve_authorized_context
from app.ai.tools.mcp_tools import execute_approved_tool, is_tool_authorized, list_tools_for_role
from app.core.auth import AuthUser, get_current_user, require_roles
from app.core.config import get_settings
from app.db.repository import AnalyticsRepository, get_repository

router = APIRouter(prefix="/api/v1", tags=["AI & RAG"])


class ChatRequest(BaseModel):
    conversationId: str | None = None
    message: str = Field(min_length=1, max_length=4000)
    patientId: str | None = None
    promptVersion: str = "v1"


class RagIngestRequest(BaseModel):
    title: str = Field(min_length=2, max_length=200)
    source: str = Field(min_length=2, max_length=120)
    content: str = Field(min_length=10, max_length=20000)
    accessRoles: list[str] = Field(min_length=1)
    departmentId: str | None = None


class RagSearchRequest(BaseModel):
    query: str = Field(min_length=2, max_length=500)
    patientId: str | None = None
    topK: int = Field(default=4, ge=1, le=10)


class ApprovalResolveRequest(BaseModel):
    decision: str = Field(pattern="^(APPROVED|REJECTED)$")
    comment: str | None = Field(default=None, max_length=500)


class FeedbackRequest(BaseModel):
    messageId: str = Field(min_length=1)
    rating: int = Field(ge=1, le=5)
    comment: str | None = Field(default=None, max_length=1000)


def get_llm_provider() -> LLMProvider:
    settings = get_settings()
    return build_provider(
        provider_name=settings.ai_provider,
        timeout_seconds=settings.ai_timeout_seconds,
        max_retries=settings.ai_max_retries,
    )


CurrentUser = Annotated[AuthUser, Depends(get_current_user)]
RagWriter = Annotated[AuthUser, Depends(require_roles("HOSPITAL_ADMIN", "DOCTOR"))]
RepoDep = Annotated[AnalyticsRepository, Depends(get_repository)]
ProviderDep = Annotated[LLMProvider, Depends(get_llm_provider)]


@router.get("/ai/tools")
def get_authorized_tools(user: CurrentUser):
    return {"success": True, "data": list_tools_for_role(user.role)}


@router.post("/ai/chat")
def chat_endpoint(
    body: ChatRequest,
    user: CurrentUser,
    repo: RepoDep,
    provider: ProviderDep,
):
    settings = get_settings()
    try:
        result = run_medicore_agent(
            repo=repo,
            provider=provider,
            user=user,
            message=body.message,
            conversation_id=body.conversationId,
            patient_id=body.patientId,
            prompt_version=body.promptVersion,
            ai_enabled=settings.ai_enabled,
        )
    except PermissionError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc

    return {
        "success": True,
        "data": {
            "conversationId": result["conversation_id"],
            "messageId": result["assistant_message_id"],
            "reply": result["response_text"],
            "citations": result.get("citations", []),
            "blocked": result.get("blocked", False),
            "blockReason": result.get("block_reason"),
            "provider": result.get("provider_name"),
            "model": result.get("model_name"),
            "pendingApproval": result.get("approval_record"),
            "diagnosticGenerationAllowed": False,
        },
    }


@router.post("/ai/chat/stream")
def chat_stream_endpoint(
    body: ChatRequest,
    user: CurrentUser,
    repo: RepoDep,
    provider: ProviderDep,
):
    settings = get_settings()
    try:
        result = run_medicore_agent(
            repo=repo,
            provider=provider,
            user=user,
            message=body.message,
            conversation_id=body.conversationId,
            patient_id=body.patientId,
            prompt_version=body.promptVersion,
            ai_enabled=settings.ai_enabled,
        )
    except PermissionError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc

    def event_stream():
        words = result["response_text"].split(" ")
        for idx, word in enumerate(words):
            token = word if idx == len(words) - 1 else f"{word} "
            yield f"data: {json.dumps({'type': 'token', 'token': token})}\n\n"
        done_payload = {
            "type": "done",
            "conversationId": result["conversation_id"],
            "messageId": result["assistant_message_id"],
            "citations": result.get("citations", []),
            "pendingApproval": result.get("approval_record"),
        }
        yield f"data: {json.dumps(done_payload)}\n\n"

    return StreamingResponse(event_stream(), media_type="text/event-stream")


@router.get("/ai/conversations")
def list_user_conversations(user: CurrentUser, repo: RepoDep):
    return {"success": True, "data": repo.list_conversations(user.user_id)}


@router.get("/ai/conversations/{conversation_id}")
def get_conversation_history(conversation_id: str, user: CurrentUser, repo: RepoDep):
    try:
        messages = repo.get_conversation_messages(conversation_id, user.user_id)
    except PermissionError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc

    if messages is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Conversation not found")
    return {"success": True, "data": messages}


@router.post("/ai/approvals/{approval_id}/resolve")
def resolve_hitl_approval(
    approval_id: str,
    body: ApprovalResolveRequest,
    user: CurrentUser,
    repo: RepoDep,
):
    existing = repo.get_tool_approval(approval_id)
    if not existing:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Approval request not found")

    if existing["status"] != "PENDING":
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Approval request already resolved")

    if user.role != "HOSPITAL_ADMIN" and existing["requested_by_id"] != user.user_id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not authorized to resolve this approval")

    if not is_tool_authorized(existing["tool_name"], user.role):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Role not authorized for tool execution")

    if body.decision == "REJECTED":
        resolved = repo.resolve_tool_approval(
            approval_id=approval_id,
            reviewed_by_id=user.user_id,
            status="REJECTED",
            comment=body.comment,
            execution_result={"executed": False, "rejected": True},
        )
        return {"success": True, "data": resolved}

    settings = get_settings()
    try:
        exec_result = execute_approved_tool(
            existing["tool_name"],
            existing["tool_args"],
            user.user_id,
            approval_id=approval_id,
            actor_role=user.role,
            patient_profile_id=user.patient_profile_id,
            api_internal_url=settings.api_internal_url,
            internal_secret=settings.internal_service_secret,
        )
    except (RuntimeError, ValueError, httpx.HTTPError) as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail={"code": "HITL_EXECUTION_FAILED", "message": str(exc)},
        ) from exc
    resolved = repo.resolve_tool_approval(
        approval_id=approval_id,
        reviewed_by_id=user.user_id,
        status="EXECUTED",
        comment=body.comment,
        execution_result=exec_result,
    )
    return {"success": True, "data": resolved}


@router.post("/ai/feedback")
def submit_ai_feedback(body: FeedbackRequest, user: CurrentUser, repo: RepoDep):
    fb = repo.save_feedback(body.messageId, user.user_id, body.rating, body.comment)
    return {"success": True, "data": fb}


@router.post("/rag/documents", status_code=201)
def ingest_rag_document(body: RagIngestRequest, _user: RagWriter, repo: RepoDep):
    res = ingest_document(
        repo=repo,
        title=body.title,
        source=body.source,
        content=body.content,
        access_roles=body.accessRoles,
        department_id=body.departmentId,
    )
    return {"success": True, "data": res}


@router.post("/rag/search")
def search_rag(body: RagSearchRequest, user: CurrentUser, repo: RepoDep):
    chunks: list[dict[str, Any]] = retrieve_authorized_context(
        repo=repo,
        user=user,
        query=body.query,
        patient_id=body.patientId,
        top_k=body.topK,
    )
    return {"success": True, "data": chunks}
