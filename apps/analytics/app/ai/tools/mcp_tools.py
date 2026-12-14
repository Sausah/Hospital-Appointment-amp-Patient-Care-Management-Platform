from __future__ import annotations

import hashlib
import hmac
import json
import time
from dataclasses import dataclass
from typing import Any

import httpx


@dataclass(frozen=True)
class McpToolDefinition:
    name: str
    description: str
    allowed_roles: tuple[str, ...]
    requires_hitl: bool
    read_only: bool
    input_schema: dict[str, Any]


MCP_TOOL_REGISTRY: dict[str, McpToolDefinition] = {
    "lookup_hospital_sop": McpToolDefinition(
        name="lookup_hospital_sop",
        description="Search role-authorized MediCore standard operating procedures and policies.",
        allowed_roles=(
            "PATIENT",
            "RECEPTIONIST",
            "DOCTOR",
            "NURSE",
            "LAB_TECHNICIAN",
            "BILLING_OFFICER",
            "HOSPITAL_ADMIN",
        ),
        requires_hitl=False,
        read_only=True,
        input_schema={"type": "object", "properties": {"query": {"type": "string"}}, "required": ["query"]},
    ),
    "get_operational_summary": McpToolDefinition(
        name="get_operational_summary",
        description="Fetch non-diagnostic operational KPIs scoped to caller role.",
        allowed_roles=("HOSPITAL_ADMIN", "DOCTOR", "NURSE", "RECEPTIONIST", "LAB_TECHNICIAN", "BILLING_OFFICER"),
        requires_hitl=False,
        read_only=True,
        input_schema={"type": "object", "properties": {}},
    ),
    "propose_appointment_booking": McpToolDefinition(
        name="propose_appointment_booking",
        description="Draft an appointment booking request requiring explicit human confirmation.",
        allowed_roles=("PATIENT", "RECEPTIONIST", "HOSPITAL_ADMIN"),
        requires_hitl=True,
        read_only=False,
        input_schema={
            "type": "object",
            "properties": {
                "patientId": {"type": "string"},
                "doctorId": {"type": "string"},
                "departmentId": {"type": "string"},
                "requestedDate": {"type": "string"},
                "department": {"type": "string"},
                "reason": {"type": "string"},
            },
            "required": ["requestedDate"],
        },
    ),
    "propose_incident_report": McpToolDefinition(
        name="propose_incident_report",
        description="Draft a hospital operational/safety incident report requiring human confirmation.",
        allowed_roles=(
            "PATIENT",
            "RECEPTIONIST",
            "DOCTOR",
            "NURSE",
            "LAB_TECHNICIAN",
            "BILLING_OFFICER",
            "HOSPITAL_ADMIN",
        ),
        requires_hitl=True,
        read_only=False,
        input_schema={
            "type": "object",
            "properties": {
                "category": {"type": "string"},
                "severity": {"type": "string"},
                "title": {"type": "string"},
                "description": {"type": "string"},
            },
            "required": ["title"],
        },
    ),
}


def list_tools_for_role(role: str) -> list[dict[str, Any]]:
    tools = []
    for tool in MCP_TOOL_REGISTRY.values():
        if role in tool.allowed_roles:
            tools.append(
                {
                    "name": tool.name,
                    "description": tool.description,
                    "requiresHitl": tool.requires_hitl,
                    "readOnly": tool.read_only,
                    "inputSchema": tool.input_schema,
                }
            )
    return tools


def is_tool_authorized(tool_name: str, role: str) -> bool:
    tool = MCP_TOOL_REGISTRY.get(tool_name)
    return tool is not None and role in tool.allowed_roles


def sign_internal_request(raw_body: str, secret: str, timestamp_sec: int | None = None) -> str:
    ts = timestamp_sec if timestamp_sec is not None else int(time.time())
    digest = hmac.new(secret.encode(), f"{ts}.{raw_body}".encode(), hashlib.sha256).hexdigest()
    return f"t={ts},v1={digest}"


def execute_approved_tool(
    tool_name: str,
    tool_args: dict[str, Any],
    reviewer_id: str,
    *,
    approval_id: str = "",
    actor_role: str = "HOSPITAL_ADMIN",
    patient_profile_id: str | None = None,
    api_internal_url: str = "",
    internal_secret: str = "",
) -> dict[str, Any]:
    tool = MCP_TOOL_REGISTRY.get(tool_name)
    if not tool:
        raise ValueError(f"Unknown MCP tool: {tool_name}")

    if api_internal_url:
        payload = {
            "approvalId": approval_id or "direct",
            "actorUserId": reviewer_id,
            "actorRole": actor_role,
            "patientProfileId": patient_profile_id,
            "toolName": tool_name,
            "toolArgs": tool_args,
        }
        raw_body = json.dumps(payload, separators=(",", ":"))
        signature = sign_internal_request(raw_body, internal_secret)
        with httpx.Client(timeout=10.0) as client:
            resp = client.post(
                f"{api_internal_url.rstrip('/')}/api/v1/ai/internal/execute-tool",
                content=raw_body,
                headers={"Content-Type": "application/json", "X-Internal-Signature": signature},
            )
            if resp.status_code >= 400:
                raise RuntimeError(f"Express HITL execution rejected ({resp.status_code}): {resp.text}")
            data = resp.json().get("data", {})
            return {
                "executed": True,
                "persisted": True,
                "toolName": tool_name,
                "approvedBy": reviewer_id,
                **data,
            }

    return {
        "executed": True,
        "persisted": False,
        "toolName": tool_name,
        "approvedBy": reviewer_id,
        "summary": f"Controlled tool '{tool_name}' executed after human approval.",
        "args": tool_args,
    }
