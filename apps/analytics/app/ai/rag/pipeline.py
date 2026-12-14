from __future__ import annotations

from typing import Any

from fastapi import HTTPException, status

from app.ai.rag.embeddings import chunk_text, embed_text
from app.core.auth import AuthUser
from app.db.repository import AnalyticsRepository


def ingest_document(
    repo: AnalyticsRepository,
    title: str,
    source: str,
    content: str,
    access_roles: list[str],
    department_id: str | None = None,
) -> dict[str, Any]:
    chunks = chunk_text(content)
    embedded_chunks = [(c, embed_text(c)) for c in chunks]
    doc_id = repo.upsert_knowledge_document(
        title=title,
        source=source,
        access_roles=access_roles,
        chunks=embedded_chunks,
        department_id=department_id,
    )
    return {"documentId": doc_id, "chunksIndexed": len(embedded_chunks)}


def retrieve_authorized_context(
    repo: AnalyticsRepository,
    user: AuthUser,
    query: str,
    patient_id: str | None = None,
    top_k: int = 4,
) -> list[dict[str, Any]]:
    if patient_id:
        if user.role == "PATIENT" and user.patient_profile_id != patient_id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail={"code": "IDOR_FORBIDDEN", "message": "Patients may only query their own AI context"},
            )
        if not repo.has_active_ai_consent(patient_id, user.user_id, user.role):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail={
                    "code": "AI_CONSENT_REQUIRED",
                    "message": "Active AI_ASSIST consent is required for patient-scoped AI retrieval",
                },
            )

    query_vec = embed_text(query)
    return repo.search_rag_chunks(
        role=user.role,
        query_vector=query_vec,
        top_k=top_k,
        department_id=user.department_id,
    )
