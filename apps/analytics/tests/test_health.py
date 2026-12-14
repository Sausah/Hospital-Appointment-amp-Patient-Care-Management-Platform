from fastapi.testclient import TestClient

from app.core.logging import redact_dict, redact_text
from app.main import app

client = TestClient(app)


def test_health_endpoint():
    response = client.get("/health")
    assert response.status_code == 200
    body = response.json()
    assert body["success"] is True
    assert body["data"]["service"] == "medicore-analytics"
    assert body["data"]["diagnosticGenerationAllowed"] is False


def test_ai_flags_endpoint():
    response = client.get("/api/v1/ai/flags")
    assert response.status_code == 200
    body = response.json()
    assert body["data"]["hitlRequiredForWrites"] is True
    assert body["data"]["medicalDiagnosisBlocked"] is True


def test_log_redaction_strips_phi_and_tokens():
    redacted = redact_dict({"patientId": "123", "diagnosis": "Sensitive note", "token": "abc"})
    assert redacted["diagnosis"] == "[REDACTED]"
    assert redacted["token"] == "[REDACTED]"
    assert redacted["patientId"] == "123"
    assert redact_text("Authorization: Bearer secret.jwt.token") == "Authorization: Bearer [REDACTED]"
