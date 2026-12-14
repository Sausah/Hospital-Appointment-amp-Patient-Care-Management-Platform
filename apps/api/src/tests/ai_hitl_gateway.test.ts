import type { Prisma } from "@prisma/client";
import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { UserRole } from "@medicore/shared-types";
import { createApp } from "../app.js";
import { env } from "../config/env.js";
import { InMemoryRevocationStore } from "../lib/redis.js";
import { signAccessToken } from "../lib/tokens.js";
import { signInternalPayload } from "../modules/ai-gateway/hitlExecutor.js";
import { createMockPrisma } from "./helpers/mockPrisma.js";

describe("AI HITL Gateway & HMAC Execution Bridge", () => {
  let prisma: ReturnType<typeof createMockPrisma>;
  let app: ReturnType<typeof createApp>;
  let patientToken: string;
  let nurseToken: string;
  let patientId: string;
  let doctorProfileId: string;
  let departmentId: string;
  let mockToolName = "propose_appointment_booking";
  let mockToolArgs: Record<string, unknown> = {};

  beforeEach(async () => {
    prisma = createMockPrisma();
    const dept = await prisma.department.create({ data: { code: "CARD", name: "Cardiology" } });
    departmentId = dept.id;

    const docUser = await prisma.user.create({
      data: { email: "doc.hitl@medicore.synthetic", passwordHash: "h", role: UserRole.DOCTOR }
    });
    const doc = await prisma.staffProfile.create({
      data: {
        userId: docUser.id,
        departmentId,
        employeeCode: "EMP-HITL-1",
        firstName: "Priya",
        lastName: "Nair",
        phone: "555-0100"
      }
    });
    doctorProfileId = doc.id;

    const patUser = await prisma.user.create({
      data: { email: "pat.hitl@medicore.synthetic", passwordHash: "h", role: UserRole.PATIENT }
    });
    const pat = await prisma.patient.create({
      data: {
        userId: patUser.id,
        mrn: "SYN-HITL-1",
        firstName: "Alex",
        lastName: "Mercer",
        dateOfBirth: new Date("1990-01-01"),
        gender: "NON_BINARY",
        phone: "555-0199",
        address: "100 Synthetic Way",
        emergencyContactName: "Jordan",
        emergencyContactPhone: "555-0198"
      }
    });
    patientId = pat.id;

    patientToken = signAccessToken({
      userId: patUser.id,
      email: patUser.email,
      role: UserRole.PATIENT,
      patientProfileId: patientId,
      jti: "pat-hitl"
    });
    nurseToken = signAccessToken({
      userId: "00000000-0000-4000-8000-000000000099",
      email: "nurse.hitl@medicore.synthetic",
      role: UserRole.NURSE,
      departmentId,
      jti: "nur-hitl"
    });

    mockToolName = "propose_appointment_booking";
    mockToolArgs = {
      department: "Cardiology",
      requestedDate: "2026-12-28",
      reason: "AI-assisted cardiology follow-up"
    };

    app = createApp({
      prisma,
      revocationStore: new InMemoryRevocationStore(),
      notifications: {
        async enqueue(input) {
          await prisma.notification.create({
            data: {
              ...input,
              metadata: (input.metadata ?? {}) as Prisma.InputJsonValue,
              status: "SENT_SANDBOX",
              sentAt: new Date()
            }
          });
        }
      },
      aiServiceTransport: {
        async chat() {
          return { status: 200, json: { data: { reply: "Mocked AI reply" } } };
        },
        async resolveApproval(_auth, approvalId, body) {
          return {
            status: 200,
            json: {
              data: {
                id: approvalId,
                status: body.decision === "APPROVED" ? "EXECUTED" : "REJECTED",
                tool_name: mockToolName,
                tool_args: mockToolArgs,
                execution_result: { executed: body.decision === "APPROVED", persisted: false }
              }
            }
          };
        }
      }
    });
  });

  it("persists a real Appointment and AuditLog when patient approves booking proposal", async () => {
    const approvalId = "11111111-1111-4111-8111-111111111111";
    const res = await request(app)
      .post(`/api/v1/ai/approvals/${approvalId}/decision`)
      .set("Authorization", `Bearer ${patientToken}`)
      .send({ decision: "APPROVED", comment: "Confirmed" });

    expect(res.status).toBe(200);
    expect(res.body.data.execution_result.persisted).toBe(true);
    expect(res.body.data.execution_result.resourceType).toBe("Appointment");

    const appointments = await prisma.appointment.findMany({ where: { patientId } });
    expect(appointments).toHaveLength(1);
    expect(appointments[0]?.doctorId).toBe(doctorProfileId);

    const audits = await prisma.auditLog.findMany({ where: { action: "AI_HITL_APPOINTMENT_CREATED" } });
    expect(audits).toHaveLength(1);
  });

  it("persists a real Incident on approval and does nothing on rejection", async () => {
    mockToolName = "propose_incident_report";
    mockToolArgs = {
      category: "SYSTEM",
      severity: "MEDIUM",
      title: "Synthetic kiosk printer outage"
    };

    const rejectRes = await request(app)
      .post("/api/v1/ai/approvals/22222222-2222-4222-8222-222222222222/decision")
      .set("Authorization", `Bearer ${patientToken}`)
      .send({ decision: "REJECTED" });
    expect(rejectRes.status).toBe(200);
    expect(await prisma.incident.count()).toBe(0);

    const approveRes = await request(app)
      .post("/api/v1/ai/approvals/33333333-3333-4333-8333-333333333333/decision")
      .set("Authorization", `Bearer ${patientToken}`)
      .send({ decision: "APPROVED" });
    expect(approveRes.status).toBe(200);
    expect(approveRes.body.data.execution_result.resourceType).toBe("Incident");
    expect(await prisma.incident.count()).toBe(1);
  });

  it("blocks unauthorized roles and cross-patient IDOR on HITL booking execution", async () => {
    const nurseBooking = await request(app)
      .post("/api/v1/ai/approvals/44444444-4444-4444-8444-444444444444/decision")
      .set("Authorization", `Bearer ${nurseToken}`)
      .send({ decision: "APPROVED" });
    expect(nurseBooking.status).toBe(403);

    mockToolArgs = {
      patientId: "99999999-9999-4999-8999-999999999999",
      department: "Cardiology",
      requestedDate: "2026-12-28"
    };
    const idorBooking = await request(app)
      .post("/api/v1/ai/approvals/55555555-5555-4555-8555-555555555555/decision")
      .set("Authorization", `Bearer ${patientToken}`)
      .send({ decision: "APPROVED" });
    expect(idorBooking.status).toBe(403);
    expect(idorBooking.body.error.code).toBe("IDOR_FORBIDDEN");
  });

  it("verifies HMAC signature on internal execution callback and rejects invalid signatures", async () => {
    const payload = {
      approvalId: "66666666-6666-4666-8666-666666666666",
      actorUserId: "00000000-0000-4000-8000-000000000010",
      actorRole: UserRole.HOSPITAL_ADMIN,
      toolName: "propose_incident_report",
      toolArgs: { category: "SECURITY", severity: "HIGH", title: "HMAC bridge verified test" }
    };

    const badSig = await request(app)
      .post("/api/v1/ai/internal/execute-tool")
      .set("X-Internal-Signature", "t=1,v1=invalid")
      .send(payload);
    expect(badSig.status).toBe(401);
    expect(badSig.body.error.code).toBe("INVALID_INTERNAL_SIGNATURE");

    const sig = signInternalPayload(JSON.stringify(payload), env.INTERNAL_SERVICE_SECRET);
    const okSig = await request(app)
      .post("/api/v1/ai/internal/execute-tool")
      .set("X-Internal-Signature", sig)
      .send(payload);
    expect(okSig.status).toBe(201);
    expect(okSig.body.data.persisted).toBe(true);
    expect(okSig.body.data.resourceType).toBe("Incident");
  });
});
