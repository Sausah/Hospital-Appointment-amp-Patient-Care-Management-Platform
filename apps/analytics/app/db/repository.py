from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta
from typing import Any, Protocol

import psycopg
from pgvector.psycopg import register_vector

from app.core.config import get_settings
from app.core.logging import get_logger

logger = get_logger(__name__)


class AnalyticsRepository(Protocol):
    def fetch_appointments(self, department_id: str | None = None, doctor_id: str | None = None) -> list[dict[str, Any]]: ...
    def fetch_lab_orders(self) -> list[dict[str, Any]]: ...
    def fetch_invoices(self) -> list[dict[str, Any]]: ...
    def has_active_ai_consent(self, patient_id: str, user_id: str, role: str) -> bool: ...
    def search_rag_chunks(
        self, role: str, query_vector: list[float], top_k: int = 4, department_id: str | None = None
    ) -> list[dict[str, Any]]: ...
    def upsert_knowledge_document(
        self, title: str, source: str, access_roles: list[str], chunks: list[tuple[str, list[float]]], department_id: str | None = None
    ) -> str: ...
    def create_or_get_conversation(self, user_id: str, conversation_id: str | None, patient_id: str | None, title: str) -> str: ...
    def list_conversations(self, user_id: str) -> list[dict[str, Any]]: ...
    def get_conversation_messages(self, conversation_id: str, user_id: str) -> list[dict[str, Any]] | None: ...
    def append_message(
        self,
        conversation_id: str,
        sender: str,
        content: str,
        prompt_version: str | None = None,
        provider: str | None = None,
        model: str | None = None,
        citations: list[dict[str, Any]] | None = None,
    ) -> str: ...
    def create_tool_approval(
        self, message_id: str, requested_by_id: str, tool_name: str, tool_args: dict[str, Any]
    ) -> dict[str, Any]: ...
    def get_tool_approval(self, approval_id: str) -> dict[str, Any] | None: ...
    def resolve_tool_approval(
        self,
        approval_id: str,
        reviewed_by_id: str,
        status: str,
        comment: str | None,
        execution_result: dict[str, Any] | None = None,
    ) -> dict[str, Any] | None: ...
    def save_feedback(self, message_id: str, user_id: str, rating: int, comment: str | None) -> dict[str, Any]: ...


class InMemoryAnalyticsRepository:
    """In-memory store for deterministic unit/integration testing without PostgreSQL."""

    def __init__(self) -> None:
        now = datetime.now(UTC)
        self.appointments: list[dict[str, Any]] = [
            {
                "id": "appt-1",
                "department_name": "Cardiology",
                "department_id": "dept-card",
                "doctor_id": "doc-1",
                "status": "COMPLETED",
                "start_at": (now - timedelta(days=2)).isoformat(),
            },
            {
                "id": "appt-2",
                "department_name": "Cardiology",
                "department_id": "dept-card",
                "doctor_id": "doc-1",
                "status": "NO_SHOW",
                "start_at": (now - timedelta(days=1)).isoformat(),
            },
            {
                "id": "appt-3",
                "department_name": "General Medicine",
                "department_id": "dept-gen",
                "doctor_id": "doc-2",
                "status": "CONFIRMED",
                "start_at": (now + timedelta(days=1)).isoformat(),
            },
        ]
        self.lab_orders: list[dict[str, Any]] = [
            {
                "id": "lab-1",
                "test_code": "CBC",
                "priority": "ROUTINE",
                "status": "VERIFIED",
                "created_at": (now - timedelta(minutes=90)).isoformat(),
                "verified_at": (now - timedelta(minutes=30)).isoformat(),
            },
            {
                "id": "lab-2",
                "test_code": "CMP",
                "priority": "STAT",
                "status": "IN_PROGRESS",
                "created_at": (now - timedelta(minutes=25)).isoformat(),
                "verified_at": None,
            },
        ]
        self.invoices: list[dict[str, Any]] = [
            {
                "id": "inv-1",
                "status": "PAID",
                "total_cents": 15000,
                "balance_due_cents": 0,
                "issued_at": (now - timedelta(days=10)).isoformat(),
            },
            {
                "id": "inv-2",
                "status": "ISSUED",
                "total_cents": 25000,
                "balance_due_cents": 25000,
                "issued_at": (now - timedelta(days=45)).isoformat(),
            },
        ]
        self.consents: list[dict[str, Any]] = []
        self.documents: list[dict[str, Any]] = []
        self.chunks: list[dict[str, Any]] = []
        self.conversations: dict[str, dict[str, Any]] = {}
        self.messages: list[dict[str, Any]] = []
        self.approvals: dict[str, dict[str, Any]] = {}
        self.feedbacks: dict[str, dict[str, Any]] = {}

    def fetch_appointments(self, department_id: str | None = None, doctor_id: str | None = None) -> list[dict[str, Any]]:
        rows = self.appointments
        if department_id:
            rows = [r for r in rows if r["department_id"] == department_id]
        if doctor_id:
            rows = [r for r in rows if r["doctor_id"] == doctor_id]
        return rows

    def fetch_lab_orders(self) -> list[dict[str, Any]]:
        return self.lab_orders

    def fetch_invoices(self) -> list[dict[str, Any]]:
        return self.invoices

    def has_active_ai_consent(self, patient_id: str, user_id: str, role: str) -> bool:
        if role == "PATIENT":
            return True
        now = datetime.now(UTC)
        for c in self.consents:
            if (
                c["patient_id"] == patient_id
                and c["scope"] == "AI_ASSIST"
                and c["status"] == "GRANTED"
                and (c.get("expires_at") is None or c["expires_at"] > now)
                and (c.get("grantee_role") == role or c.get("grantee_user_id") == user_id)
            ):
                return True
        return False

    def upsert_knowledge_document(
        self,
        title: str,
        source: str,
        access_roles: list[str],
        chunks: list[tuple[str, list[float]]],
        department_id: str | None = None,
    ) -> str:
        doc_id = str(uuid.uuid4())
        self.documents.append(
            {
                "id": doc_id,
                "title": title,
                "source": source,
                "access_roles": access_roles,
                "department_id": department_id,
                "is_active": True,
            }
        )
        for idx, (content, vec) in enumerate(chunks):
            self.chunks.append(
                {
                    "id": str(uuid.uuid4()),
                    "document_id": doc_id,
                    "title": title,
                    "source": source,
                    "access_roles": access_roles,
                    "department_id": department_id,
                    "chunk_index": idx,
                    "content": content,
                    "embedding": vec,
                }
            )
        return doc_id

    def search_rag_chunks(
        self, role: str, query_vector: list[float], top_k: int = 4, department_id: str | None = None
    ) -> list[dict[str, Any]]:
        scored: list[dict[str, Any]] = []
        for chunk in self.chunks:
            if role not in chunk["access_roles"]:
                continue
            if department_id and chunk["department_id"] and chunk["department_id"] != department_id:
                continue
            score = sum(a * b for a, b in zip(query_vector, chunk["embedding"]))
            if score <= 0.1:
                continue
            scored.append(
                {
                    "documentId": chunk["document_id"],
                    "title": chunk["title"],
                    "source": chunk["source"],
                    "chunkIndex": chunk["chunk_index"],
                    "content": chunk["content"],
                    "score": round(float(score), 4),
                }
            )
        scored.sort(key=lambda item: item["score"], reverse=True)
        return scored[:top_k]

    def create_or_get_conversation(
        self, user_id: str, conversation_id: str | None, patient_id: str | None, title: str
    ) -> str:
        if conversation_id and conversation_id in self.conversations:
            conv = self.conversations[conversation_id]
            if conv["user_id"] != user_id:
                raise PermissionError("Cannot access another user's AI conversation")
            return conversation_id
        new_id = conversation_id or str(uuid.uuid4())
        self.conversations[new_id] = {
            "id": new_id,
            "user_id": user_id,
            "patient_id": patient_id,
            "title": title[:120],
            "created_at": datetime.now(UTC).isoformat(),
        }
        return new_id

    def list_conversations(self, user_id: str) -> list[dict[str, Any]]:
        return [c for c in self.conversations.values() if c["user_id"] == user_id]

    def get_conversation_messages(self, conversation_id: str, user_id: str) -> list[dict[str, Any]] | None:
        conv = self.conversations.get(conversation_id)
        if not conv:
            return None
        if conv["user_id"] != user_id:
            raise PermissionError("Cannot view another user's AI conversation")
        return [m for m in self.messages if m["conversation_id"] == conversation_id]

    def append_message(
        self,
        conversation_id: str,
        sender: str,
        content: str,
        prompt_version: str | None = None,
        provider: str | None = None,
        model: str | None = None,
        citations: list[dict[str, Any]] | None = None,
    ) -> str:
        msg_id = str(uuid.uuid4())
        self.messages.append(
            {
                "id": msg_id,
                "conversation_id": conversation_id,
                "sender": sender,
                "content": content,
                "prompt_version": prompt_version,
                "provider": provider,
                "model": model,
                "citations": citations or [],
                "created_at": datetime.now(UTC).isoformat(),
            }
        )
        return msg_id

    def create_tool_approval(
        self, message_id: str, requested_by_id: str, tool_name: str, tool_args: dict[str, Any]
    ) -> dict[str, Any]:
        approval_id = str(uuid.uuid4())
        rec = {
            "id": approval_id,
            "message_id": message_id,
            "requested_by_id": requested_by_id,
            "tool_name": tool_name,
            "tool_args": tool_args,
            "status": "PENDING",
            "reviewed_by_id": None,
            "review_comment": None,
            "execution_result": None,
            "created_at": datetime.now(UTC).isoformat(),
        }
        self.approvals[approval_id] = rec
        return rec

    def get_tool_approval(self, approval_id: str) -> dict[str, Any] | None:
        return self.approvals.get(approval_id)

    def resolve_tool_approval(
        self,
        approval_id: str,
        reviewed_by_id: str,
        status: str,
        comment: str | None,
        execution_result: dict[str, Any] | None = None,
    ) -> dict[str, Any] | None:
        rec = self.approvals.get(approval_id)
        if not rec:
            return None
        rec["status"] = status
        rec["reviewed_by_id"] = reviewed_by_id
        rec["review_comment"] = comment
        rec["execution_result"] = execution_result
        return rec

    def save_feedback(self, message_id: str, user_id: str, rating: int, comment: str | None) -> dict[str, Any]:
        fb = {
            "id": str(uuid.uuid4()),
            "message_id": message_id,
            "user_id": user_id,
            "rating": rating,
            "comment": comment,
            "created_at": datetime.now(UTC).isoformat(),
        }
        self.feedbacks[message_id] = fb
        return fb


class PostgresAnalyticsRepository:
    """PostgreSQL + pgvector authoritative repository."""

    def __init__(self, database_url: str) -> None:
        self.database_url = database_url

    def _connect(self):
        conn = psycopg.connect(self.database_url)
        try:
            register_vector(conn)
        except (psycopg.Error, RuntimeError, TypeError) as exc:
            logger.warning("pgvector extension registration skipped: %s", exc)
        return conn

    def fetch_appointments(self, department_id: str | None = None, doctor_id: str | None = None) -> list[dict[str, Any]]:
        query = """
            SELECT a.id::text, d.name AS department_name, a.department_id::text,
                   a.doctor_id::text, a.status::text, a.start_at
            FROM appointments a
            JOIN departments d ON d.id = a.department_id
            WHERE (%s::uuid IS NULL OR a.department_id = %s::uuid)
              AND (%s::uuid IS NULL OR a.doctor_id = %s::uuid)
        """
        with self._connect() as conn, conn.cursor() as cur:
            cur.execute(query, (department_id, department_id, doctor_id, doctor_id))
            cols = [desc[0] for desc in cur.description]
            return [dict(zip(cols, row)) for row in cur.fetchall()]

    def fetch_lab_orders(self) -> list[dict[str, Any]]:
        query = """
            SELECT id::text, test_code, priority::text, status::text, created_at, verified_at
            FROM lab_orders
        """
        with self._connect() as conn, conn.cursor() as cur:
            cur.execute(query)
            cols = [desc[0] for desc in cur.description]
            return [dict(zip(cols, row)) for row in cur.fetchall()]

    def fetch_invoices(self) -> list[dict[str, Any]]:
        query = """
            SELECT id::text, status::text, total_cents, balance_due_cents, issued_at
            FROM invoices
        """
        with self._connect() as conn, conn.cursor() as cur:
            cur.execute(query)
            cols = [desc[0] for desc in cur.description]
            return [dict(zip(cols, row)) for row in cur.fetchall()]

    def has_active_ai_consent(self, patient_id: str, user_id: str, role: str) -> bool:
        if role == "PATIENT":
            return True
        query = """
            SELECT 1 FROM consents
            WHERE patient_id = %s::uuid
              AND scope = 'AI_ASSIST'
              AND status = 'GRANTED'
              AND (expires_at IS NULL OR expires_at > NOW())
              AND (grantee_user_id = %s::uuid OR grantee_role = %s::"UserRole"
                   OR (grantee_user_id IS NULL AND grantee_role IS NULL))
            LIMIT 1
        """
        with self._connect() as conn, conn.cursor() as cur:
            cur.execute(query, (patient_id, user_id, role))
            return cur.fetchone() is not None

    def upsert_knowledge_document(
        self,
        title: str,
        source: str,
        access_roles: list[str],
        chunks: list[tuple[str, list[float]]],
        department_id: str | None = None,
    ) -> str:
        doc_id = str(uuid.uuid4())
        with self._connect() as conn, conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO knowledge_documents (id, title, source, access_roles, department_id, is_active)
                VALUES (%s::uuid, %s, %s, %s, %s::uuid, true)
                """,
                (doc_id, title, source, access_roles, department_id),
            )
            for idx, (content, vec) in enumerate(chunks):
                cur.execute(
                    """
                    INSERT INTO document_embeddings (id, document_id, chunk_index, content, embedding)
                    VALUES (%s::uuid, %s::uuid, %s, %s, %s::vector)
                    """,
                    (str(uuid.uuid4()), doc_id, idx, content, vec),
                )
            conn.commit()
        return doc_id

    def search_rag_chunks(
        self, role: str, query_vector: list[float], top_k: int = 4, department_id: str | None = None
    ) -> list[dict[str, Any]]:
        query = """
            SELECT kd.id::text AS document_id, kd.title, kd.source, de.chunk_index, de.content,
                   1 - (de.embedding <=> %s::vector) AS score
            FROM document_embeddings de
            JOIN knowledge_documents kd ON kd.id = de.document_id
            WHERE kd.is_active = true
              AND %s = ANY(kd.access_roles)
              AND (%s::uuid IS NULL OR kd.department_id IS NULL OR kd.department_id = %s::uuid)
              AND (1 - (de.embedding <=> %s::vector)) > 0.1
            ORDER BY de.embedding <=> %s::vector ASC
            LIMIT %s
        """
        with self._connect() as conn, conn.cursor() as cur:
            cur.execute(query, (query_vector, role, department_id, department_id, query_vector, query_vector, top_k))
            rows = cur.fetchall()
        return [
            {
                "documentId": r[0],
                "title": r[1],
                "source": r[2],
                "chunkIndex": r[3],
                "content": r[4],
                "score": round(float(r[5] or 0.0), 4),
            }
            for r in rows
        ]

    def create_or_get_conversation(
        self, user_id: str, conversation_id: str | None, patient_id: str | None, title: str
    ) -> str:
        with self._connect() as conn, conn.cursor() as cur:
            if conversation_id:
                cur.execute("SELECT user_id::text FROM ai_conversations WHERE id = %s::uuid", (conversation_id,))
                row = cur.fetchone()
                if row:
                    if row[0] != user_id:
                        raise PermissionError("Cannot access another user's AI conversation")
                    return conversation_id
            new_id = conversation_id or str(uuid.uuid4())
            cur.execute(
                """
                INSERT INTO ai_conversations (id, user_id, patient_id, title, created_at, updated_at)
                VALUES (%s::uuid, %s::uuid, %s::uuid, %s, NOW(), NOW())
                """,
                (new_id, user_id, patient_id, title[:120]),
            )
            conn.commit()
            return new_id

    def list_conversations(self, user_id: str) -> list[dict[str, Any]]:
        with self._connect() as conn, conn.cursor() as cur:
            cur.execute(
                """
                SELECT id::text, user_id::text, patient_id::text, title, created_at
                FROM ai_conversations WHERE user_id = %s::uuid ORDER BY updated_at DESC
                """,
                (user_id,),
            )
            cols = [desc[0] for desc in cur.description]
            return [dict(zip(cols, row)) for row in cur.fetchall()]

    def get_conversation_messages(self, conversation_id: str, user_id: str) -> list[dict[str, Any]] | None:
        with self._connect() as conn, conn.cursor() as cur:
            cur.execute("SELECT user_id::text FROM ai_conversations WHERE id = %s::uuid", (conversation_id,))
            owner = cur.fetchone()
            if not owner:
                return None
            if owner[0] != user_id:
                raise PermissionError("Cannot view another user's AI conversation")
            cur.execute(
                """
                SELECT id::text, conversation_id::text, sender, content, prompt_version, provider, model, citations, created_at
                FROM ai_messages WHERE conversation_id = %s::uuid ORDER BY created_at ASC
                """,
                (conversation_id,),
            )
            cols = [desc[0] for desc in cur.description]
            return [dict(zip(cols, row)) for row in cur.fetchall()]

    def append_message(
        self,
        conversation_id: str,
        sender: str,
        content: str,
        prompt_version: str | None = None,
        provider: str | None = None,
        model: str | None = None,
        citations: list[dict[str, Any]] | None = None,
    ) -> str:
        msg_id = str(uuid.uuid4())
        with self._connect() as conn, conn.cursor() as cur:
            import json

            cur.execute(
                """
                INSERT INTO ai_messages (id, conversation_id, sender, content, prompt_version, provider, model, citations, created_at)
                VALUES (%s::uuid, %s::uuid, %s, %s, %s, %s, %s, %s::jsonb, NOW())
                """,
                (msg_id, conversation_id, sender, content, prompt_version, provider, model, json.dumps(citations or [])),
            )
            conn.commit()
        return msg_id

    def create_tool_approval(
        self, message_id: str, requested_by_id: str, tool_name: str, tool_args: dict[str, Any]
    ) -> dict[str, Any]:
        import json

        approval_id = str(uuid.uuid4())
        with self._connect() as conn, conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO ai_tool_approvals (id, message_id, requested_by_id, tool_name, tool_args, status, created_at, updated_at)
                VALUES (%s::uuid, %s::uuid, %s::uuid, %s, %s::jsonb, 'PENDING', NOW(), NOW())
                """,
                (approval_id, message_id, requested_by_id, tool_name, json.dumps(tool_args)),
            )
            conn.commit()
        return {
            "id": approval_id,
            "message_id": message_id,
            "requested_by_id": requested_by_id,
            "tool_name": tool_name,
            "tool_args": tool_args,
            "status": "PENDING",
        }

    def get_tool_approval(self, approval_id: str) -> dict[str, Any] | None:
        with self._connect() as conn, conn.cursor() as cur:
            cur.execute(
                """
                SELECT id::text, message_id::text, requested_by_id::text, reviewed_by_id::text,
                       tool_name, tool_args, status::text, review_comment, execution_result
                FROM ai_tool_approvals WHERE id = %s::uuid
                """,
                (approval_id,),
            )
            row = cur.fetchone()
            if not row:
                return None
            cols = [desc[0] for desc in cur.description]
            return dict(zip(cols, row))

    def resolve_tool_approval(
        self,
        approval_id: str,
        reviewed_by_id: str,
        status: str,
        comment: str | None,
        execution_result: dict[str, Any] | None = None,
    ) -> dict[str, Any] | None:
        import json

        with self._connect() as conn, conn.cursor() as cur:
            cur.execute(
                """
                UPDATE ai_tool_approvals
                SET status = %s::"AiToolApprovalStatus",
                    reviewed_by_id = %s::uuid,
                    review_comment = %s,
                    execution_result = %s::jsonb,
                    updated_at = NOW()
                WHERE id = %s::uuid
                """,
                (status, reviewed_by_id, comment, json.dumps(execution_result) if execution_result else None, approval_id),
            )
            conn.commit()
        return self.get_tool_approval(approval_id)

    def save_feedback(self, message_id: str, user_id: str, rating: int, comment: str | None) -> dict[str, Any]:
        fb_id = str(uuid.uuid4())
        with self._connect() as conn, conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO ai_feedback (id, message_id, user_id, rating, comment, created_at)
                VALUES (%s::uuid, %s::uuid, %s::uuid, %s, %s, NOW())
                ON CONFLICT (message_id) DO UPDATE SET rating = EXCLUDED.rating, comment = EXCLUDED.comment
                """,
                (fb_id, message_id, user_id, rating, comment),
            )
            conn.commit()
        return {"id": fb_id, "message_id": message_id, "user_id": user_id, "rating": rating, "comment": comment}


_default_repo: AnalyticsRepository | None = None


def get_repository() -> AnalyticsRepository:
    global _default_repo
    if _default_repo is None:
        settings = get_settings()
        if settings.environment == "test":
            _default_repo = InMemoryAnalyticsRepository()
        else:
            _default_repo = PostgresAnalyticsRepository(settings.database_url)
    return _default_repo
