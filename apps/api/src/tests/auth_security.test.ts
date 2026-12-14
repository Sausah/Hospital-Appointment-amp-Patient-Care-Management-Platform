import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { UserRole } from "@medicore/shared-types";
import { createApp } from "../app.js";
import { InMemoryRevocationStore } from "../lib/redis.js";
import { signAccessToken } from "../lib/tokens.js";
import { createMockPrisma } from "./helpers/mockPrisma.js";

describe("Phase 3 Security Foundation: Auth, RBAC, ReBAC, IDOR, Consent, Audit & Incidents", () => {
  let prisma: ReturnType<typeof createMockPrisma>;
  let revocationStore: InMemoryRevocationStore;
  let app: ReturnType<typeof createApp>;

  beforeEach(() => {
    prisma = createMockPrisma();
    revocationStore = new InMemoryRevocationStore();
    app = createApp({
      prisma,
      revocationStore,
      notifications: { async enqueue() {} }
    });
  });

  async function registerPatient(email: string) {
    const res = await request(app).post("/api/v1/auth/register").send({
      email,
      password: "StrongPassword#2026!",
      firstName: "Alex",
      lastName: "Synthetic",
      dateOfBirth: "1990-01-15",
      gender: "NON_BINARY",
      phone: "+1-555-0199",
      address: "100 Synthetic Way",
      emergencyContactName: "Jordan Synthetic",
      emergencyContactPhone: "+1-555-0198"
    });
    expect(res.status).toBe(201);
    return res.body.data;
  }

  it("enforces password validation on registration (invalid-input)", async () => {
    const res = await request(app).post("/api/v1/auth/register").send({
      email: "bad@medicore.synthetic",
      password: "weak",
      firstName: "Bad",
      lastName: "Input"
    });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
  });

  it("rotates refresh tokens and revokes entire family on reuse detection (failure-path)", async () => {
    const reg = await registerPatient("rotate@medicore.synthetic");
    const refreshRes = await request(app)
      .post("/api/v1/auth/refresh")
      .send({ refreshToken: reg.refreshToken });
    expect(refreshRes.status).toBe(200);
    expect(refreshRes.body.data.accessToken).toBeTruthy();

    const replayRes = await request(app)
      .post("/api/v1/auth/refresh")
      .send({ refreshToken: reg.refreshToken });
    expect(replayRes.status).toBe(401);
    expect(replayRes.body.error.code).toBe("TOKEN_REUSE_DETECTED");

    const secondUse = await request(app)
      .post("/api/v1/auth/refresh")
      .send({ refreshToken: refreshRes.body.data.refreshToken });
    expect(secondUse.status).toBe(401);
  });

  it("locks account after 5 failed login attempts and revokes access token on logout", async () => {
    await registerPatient("lockout@medicore.synthetic");

    for (let i = 0; i < 5; i++) {
      const failRes = await request(app).post("/api/v1/auth/login").send({
        email: "lockout@medicore.synthetic",
        password: "WrongPassword#123"
      });
      expect(failRes.status).toBe(401);
    }

    const lockedRes = await request(app).post("/api/v1/auth/login").send({
      email: "lockout@medicore.synthetic",
      password: "StrongPassword#2026!"
    });
    expect(lockedRes.status).toBe(423);
    expect(lockedRes.body.error.code).toBe("ACCOUNT_LOCKED");

    const reg2 = await registerPatient("logout@medicore.synthetic");
    const logoutRes = await request(app)
      .post("/api/v1/auth/logout")
      .set("Authorization", `Bearer ${reg2.accessToken}`)
      .send({ refreshToken: reg2.refreshToken });
    expect(logoutRes.status).toBe(200);

    const meAfterLogout = await request(app)
      .get("/api/v1/auth/me")
      .set("Authorization", `Bearer ${reg2.accessToken}`);
    expect(meAfterLogout.status).toBe(401);
    expect(meAfterLogout.body.error.code).toBe("TOKEN_REVOKED");
  });

  it("blocks cross-patient IDOR and non-admin audit access (authorization)", async () => {
    const patientA = await registerPatient("patienta@medicore.synthetic");
    const patientB = await registerPatient("patientb@medicore.synthetic");

    const idorRead = await request(app)
      .get(`/api/v1/patients/${patientB.user.patientProfileId}`)
      .set("Authorization", `Bearer ${patientA.accessToken}`);
    expect(idorRead.status).toBe(403);
    expect(idorRead.body.error.code).toBe("IDOR_FORBIDDEN");

    const nonAdminAudit = await request(app)
      .get("/api/v1/audit-logs")
      .set("Authorization", `Bearer ${patientA.accessToken}`);
    expect(nonAdminAudit.status).toBe(403);

    const adminToken = signAccessToken({
      userId: "00000000-0000-4000-8000-000000000001",
      email: "admin@medicore.synthetic",
      role: UserRole.HOSPITAL_ADMIN,
      jti: "admin-jti-1"
    });
    const adminAudit = await request(app)
      .get("/api/v1/audit-logs")
      .set("Authorization", `Bearer ${adminToken}`);
    expect(adminAudit.status).toBe(200);
    expect(adminAudit.body.data.length).toBeGreaterThanOrEqual(2);
  });

  it("grants and revokes patient consent and enforces incident state transitions", async () => {
    const patient = await registerPatient("consent@medicore.synthetic");

    const consentRes = await request(app)
      .post("/api/v1/consents")
      .set("Authorization", `Bearer ${patient.accessToken}`)
      .send({
        granteeRole: UserRole.DOCTOR,
        scope: "CLINICAL_READ",
        purpose: "Cardiology checkup"
      });
    expect(consentRes.status).toBe(201);

    const revokeRes = await request(app)
      .patch(`/api/v1/consents/${consentRes.body.data.id}/revoke`)
      .set("Authorization", `Bearer ${patient.accessToken}`);
    expect(revokeRes.status).toBe(200);
    expect(revokeRes.body.data.status).toBe("REVOKED");

    const incidentRes = await request(app)
      .post("/api/v1/incidents")
      .set("Authorization", `Bearer ${patient.accessToken}`)
      .send({
        category: "DATA_PRIVACY",
        severity: "MEDIUM",
        title: "Synthetic privacy review request",
        description: "Testing incident reporting and admin triage workflow."
      });
    expect(incidentRes.status).toBe(201);

    const adminToken = signAccessToken({
      userId: "00000000-0000-4000-8000-000000000001",
      email: "admin@medicore.synthetic",
      role: UserRole.HOSPITAL_ADMIN,
      jti: "admin-jti-2"
    });

    const invalidTransition = await request(app)
      .patch(`/api/v1/incidents/${incidentRes.body.data.id}/status`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ status: "RESOLVED" });
    expect(invalidTransition.status).toBe(422);
  });
});
