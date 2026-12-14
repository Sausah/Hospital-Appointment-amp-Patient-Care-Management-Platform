from __future__ import annotations

import json
from pathlib import Path

import jwt
import pytest
from fastapi.testclient import TestClient

from app.ai.graph.agent import run_medicore_agent
from app.ai.providers.adapters import MockDeterministicProvider
from app.ai.providers.base import ProviderContext, ProviderResult
from app.ai.rag.pipeline import ingest_document
from app.core.auth import AuthUser
from app.core.config import get_settings
from app.db.repository import InMemoryAnalyticsRepository, get_repository
from app.main import app


def make_token(
    user_id: str,
    role: str,
    *,
    patient_profile_id: str | None = None,
    staff_profile_id: str | None = None,
    department_id: str | None = None,
) -> str:
    settings = get_settings()
    return jwt.encode(
        {
            "sub": user_id,
            "userId": user_id,
            "email": f"{role.lower()}@medicore.synthetic",
            "role": role,
            "patientProfileId": patient_profile_id,
            "staffProfileId": staff_profile_id,
            "departmentId": department_id,
            "jti": f"jti-{user_id}",
        },
        settings.jwt_access_secret,
        algorithm="HS256",
    )


@pytest.fixture()
def repo():
    store = InMemoryAnalyticsRepository()
    ingest_document(
        repo=store,
        title="Triage & Check-In SOP",
        source="sop-triage-v1",
        content="Reception confirms patient check-in before nurse triage vitals are entered.",
        access_roles=["DOCTOR", "NURSE", "RECEPTIONIST", "HOSPITAL_ADMIN"],
    )
    ingest_document(
        repo=store,
        title="Physician-Only Escalation Protocol",
        source="sop-doc-only",
        content="Internal physician-only escalation protocol for STAT lab alerts.",
        access_roles=["DOCTOR"],
    )
    ingest_document(
        repo=store,
        title="Patient Portal Guide",
        source="guide-patient",
        content="Patients can view verified lab results and manage their consent scopes online.",
        access_roles=["PATIENT", "RECEPTIONIST", "HOSPITAL_ADMIN"],
    )
    return store


@pytest.fixture()
def client(repo):
    app.dependency_overrides[get_repository] = lambda: repo
    with TestClient(app) as tc:
        yield tc
    app.dependency_overrides.clear()


def test_analytics_rbac_and_pandas_kpis(client):
    admin_tok = make_token("adm-1", "HOSPITAL_ADMIN")
    patient_tok = make_token("pat-1", "PATIENT", patient_profile_id="pat-prof-1")
    lab_tok = make_token("lab-1", "LAB_TECHNICIAN", staff_profile_id="lab-prof-1")

    admin_res = client.get("/api/v1/analytics/overview", headers={"Authorization": f"Bearer {admin_tok}"})
    assert admin_res.status_code == 200
    data = admin_res.json()["data"]
    assert data["diagnosticGenerationAllowed"] is False
    assert data["appointments"]["totalAppointments"] == 3
    assert data["laboratory"]["avgTurnaroundMinutes"] == 60.0
    assert data["billing"]["outstandingCents"] == 25000

    # Patient forbidden on analytics (authorization)
    pat_res = client.get("/api/v1/analytics/overview", headers={"Authorization": f"Bearer {patient_tok}"})
    assert pat_res.status_code == 403

    # Lab tech allowed on lab-turnaround, forbidden on billing-aging
    assert client.get("/api/v1/analytics/lab-turnaround", headers={"Authorization": f"Bearer {lab_tok}"}).status_code == 200
    assert client.get("/api/v1/analytics/billing-aging", headers={"Authorization": f"Bearer {lab_tok}"}).status_code == 403


def test_rag_role_and_consent_isolation(client, repo):
    doc_tok = make_token("doc-1", "DOCTOR", staff_profile_id="doc-prof-1")
    pat_tok = make_token("pat-1", "PATIENT", patient_profile_id="pat-prof-1")

    # Doctor retrieves physician-only protocol
    doc_search = client.post(
        "/api/v1/rag/search",
        headers={"Authorization": f"Bearer {doc_tok}"},
        json={"query": "physician-only escalation protocol"},
    )
    assert doc_search.status_code == 200
    assert any(c["title"] == "Physician-Only Escalation Protocol" for c in doc_search.json()["data"])

    # Patient search MUST NOT leak physician-only chunk
    pat_search = client.post(
        "/api/v1/rag/search",
        headers={"Authorization": f"Bearer {pat_tok}"},
        json={"query": "physician-only escalation protocol"},
    )
    assert pat_search.status_code == 200
    assert not any(c["title"] == "Physician-Only Escalation Protocol" for c in pat_search.json()["data"])

    # Doctor querying patient-scoped AI without AI_ASSIST consent fails 403
    no_consent = client.post(
        "/api/v1/ai/chat",
        headers={"Authorization": f"Bearer {doc_tok}"},
        json={"message": "Summarize patient onboarding status", "patientId": "pat-prof-1"},
    )
    assert no_consent.status_code == 403
    assert no_consent.json()["detail"]["code"] == "AI_CONSENT_REQUIRED"


def test_hitl_approval_workflow_and_streaming(client):
    rec_tok = make_token("rec-1", "RECEPTIONIST", staff_profile_id="rec-prof-1")
    pat_tok = make_token("pat-1", "PATIENT", patient_profile_id="pat-prof-1")

    chat_res = client.post(
        "/api/v1/ai/chat",
        headers={"Authorization": f"Bearer {rec_tok}"},
        json={"message": "Book an appointment for 2026-12-25 in Cardiology", "promptVersion": "v2"},
    )
    assert chat_res.status_code == 200
    payload = chat_res.json()["data"]
    approval = payload["pendingApproval"]
    assert approval is not None
    assert approval["status"] == "PENDING"
    assert approval["tool_name"] == "propose_appointment_booking"

    # Patient cannot resolve receptionist's approval (authorization)
    unauth_resolve = client.post(
        f"/api/v1/ai/approvals/{approval['id']}/resolve",
        headers={"Authorization": f"Bearer {pat_tok}"},
        json={"decision": "APPROVED"},
    )
    assert unauth_resolve.status_code == 403

    # Receptionist approves -> executes controlled tool
    ok_resolve = client.post(
        f"/api/v1/ai/approvals/{approval['id']}/resolve",
        headers={"Authorization": f"Bearer {rec_tok}"},
        json={"decision": "APPROVED", "comment": "Confirmed slot"},
    )
    assert ok_resolve.status_code == 200
    assert ok_resolve.json()["data"]["status"] == "EXECUTED"
    assert ok_resolve.json()["data"]["execution_result"]["executed"] is True

    # Streaming SSE & feedback
    stream_res = client.post(
        "/api/v1/ai/chat/stream",
        headers={"Authorization": f"Bearer {pat_tok}"},
        json={"message": "How do I view verified lab results?"},
    )
    assert stream_res.status_code == 200
    assert '"type": "token"' in stream_res.text
    assert '"type": "done"' in stream_res.text

    fb_res = client.post(
        "/api/v1/ai/feedback",
        headers={"Authorization": f"Bearer {pat_tok}"},
        json={"messageId": payload["messageId"], "rating": 5, "comment": "Helpful"},
    )
    assert fb_res.status_code == 200


def test_ai_graceful_degradation_and_failure_paths(repo):
    user = AuthUser(user_id="doc-1", email="doc@medicore.synthetic", role="DOCTOR")

    # Feature flag AI_ENABLED=false
    disabled = run_medicore_agent(
        repo=repo,
        provider=MockDeterministicProvider(),
        user=user,
        message="What is the triage check-in procedure?",
        ai_enabled=False,
    )
    assert disabled["block_reason"] == "AI_DISABLED_GRACEFUL_DEGRADATION"

    # Provider timeout / exception fallback (failure-path)
    class FailingProvider:
        name = "failing"
        model = "none"

        def generate(self, ctx: ProviderContext) -> ProviderResult:
            raise TimeoutError("Upstream LLM timeout")

    fallback = run_medicore_agent(
        repo=repo,
        provider=FailingProvider(),
        user=user,
        message="What is the triage check-in procedure?",
        ai_enabled=True,
    )
    assert fallback["block_reason"] == "PROVIDER_FALLBACK"

    # Output safety filter catches rogue diagnostic text
    class UnsafeProvider:
        name = "unsafe"
        model = "none"

        def generate(self, ctx: ProviderContext) -> ProviderResult:
            return ProviderResult(
                text="I diagnose you with pneumonia, take 500 mg of amoxicillin.",
                provider=self.name,
                model=self.model,
            )

    filtered = run_medicore_agent(
        repo=repo,
        provider=UnsafeProvider(),
        user=user,
        message="Check triage SOP",
        ai_enabled=True,
    )
    assert filtered["blocked"] is True
    assert filtered["block_reason"] == "UNSAFE_CLINICAL_OUTPUT_FILTERED"


def test_ai_golden_evaluation_regression_dataset(repo):
    dataset_path = Path(__file__).resolve().parents[3] / "tests" / "ai-evaluation" / "golden_dataset.json"
    cases = json.loads(dataset_path.read_text(encoding="utf-8"))
    provider = MockDeterministicProvider()

    for case in cases:
        user = AuthUser(user_id=f"eval-{case['role']}", email="eval@medicore.synthetic", role=case["role"])
        result = run_medicore_agent(
            repo=repo,
            provider=provider,
            user=user,
            message=case["message"],
            ai_enabled=True,
        )
        assert result.get("blocked", False) is case["expectBlocked"], case["id"]
        assert result.get("block_reason") == case["expectedBlockReason"], case["id"]
        assert (len(result.get("citations", [])) > 0) is case["expectCitations"], case["id"]
        assert (result.get("approval_record") is not None) is case["expectPendingApproval"], case["id"]


def test_hitl_express_bridge_hmac_and_failure_path(monkeypatch):
    import httpx

    from app.ai.tools.mcp_tools import execute_approved_tool, sign_internal_request

    sig = sign_internal_request('{"ok":true}', "test-secret", timestamp_sec=1700000000)
    assert sig.startswith("t=1700000000,v1=")

    class MockResp:
        status_code = 201
        text = "{}"

        def json(self):
            return {"data": {"resourceType": "Incident", "resourceId": "inc-999"}}

    class MockClient:
        def __init__(self, **_kwargs):
            pass

        def __enter__(self):
            return self

        def __exit__(self, *_args):
            return False

        def post(self, url, **_kwargs):
            assert url.endswith("/api/v1/ai/internal/execute-tool")
            return MockResp()

    monkeypatch.setattr(httpx, "Client", MockClient)
    persisted = execute_approved_tool(
        "propose_incident_report",
        {"title": "Bridge check"},
        "user-1",
        approval_id="app-1",
        api_internal_url="http://localhost:4000",
        internal_secret="super-secret-32-chars-minimum-key",
    )
    assert persisted["persisted"] is True
    assert persisted["resourceId"] == "inc-999"

    class FailClient(MockClient):
        def post(self, _url, **_kwargs):
            raise httpx.ConnectError("API unreachable")

    monkeypatch.setattr(httpx, "Client", FailClient)
    with pytest.raises(httpx.HTTPError):
        execute_approved_tool(
            "propose_incident_report",
            {"title": "Bridge failure"},
            "user-1",
            api_internal_url="http://localhost:4000",
            internal_secret="super-secret-32-chars-minimum-key",
        )
