import type { Prisma } from "@prisma/client";
import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { UserRole } from "@medicore/shared-types";
import { createApp } from "../app.js";
import { InMemoryRevocationStore } from "../lib/redis.js";
import { signAccessToken } from "../lib/tokens.js";
import { createMockPrisma } from "./helpers/mockPrisma.js";

describe("Phase 4 Clinical & Administrative Modules (Assessments 04-08, 11-12)", () => {
  let prisma: ReturnType<typeof createMockPrisma>;
  let app: ReturnType<typeof createApp>;
  let adminToken: string;
  let receptionistToken: string;
  let doctorToken: string;
  let nurseToken: string;
  let labTechToken: string;
  let billingToken: string;
  let patientToken: string;
  let departmentId: string;
  let doctorProfileId: string;
  let patientId: string;
  let patientUserId: string;
  let shouldFailFhir = false;

  beforeEach(async () => {
    shouldFailFhir = false;
    prisma = createMockPrisma();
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
      fhirTransport: {
        async send() {
          if (shouldFailFhir) throw new Error("FHIR endpoint unreachable");
          return { fhirId: "fhir-mock-123" };
        }
      }
    });

    const dept = await prisma.department.create({
      data: { code: "CARD", name: "Cardiology" }
    });
    departmentId = dept.id;

    const docUser = await prisma.user.create({
      data: { email: "doc@medicore.synthetic", passwordHash: "h", role: UserRole.DOCTOR }
    });
    const docProfile = await prisma.staffProfile.create({
      data: {
        userId: docUser.id,
        departmentId,
        employeeCode: "EMP-DOC-1",
        firstName: "Priya",
        lastName: "Nair",
        phone: "555-0101"
      }
    });
    doctorProfileId = docProfile.id;

    const nurseUser = await prisma.user.create({
      data: { email: "nurse@medicore.synthetic", passwordHash: "h", role: UserRole.NURSE }
    });
    const nurseProfile = await prisma.staffProfile.create({
      data: {
        userId: nurseUser.id,
        departmentId,
        employeeCode: "EMP-NUR-1",
        firstName: "Hannah",
        lastName: "Brooks",
        phone: "555-0102"
      }
    });

    const labUser = await prisma.user.create({
      data: { email: "lab@medicore.synthetic", passwordHash: "h", role: UserRole.LAB_TECHNICIAN }
    });
    const labProfile = await prisma.staffProfile.create({
      data: {
        userId: labUser.id,
        departmentId,
        employeeCode: "EMP-LAB-1",
        firstName: "Devon",
        lastName: "Patel",
        phone: "555-0103"
      }
    });

    const billingUser = await prisma.user.create({
      data: { email: "bill@medicore.synthetic", passwordHash: "h", role: UserRole.BILLING_OFFICER }
    });
    const billingProfile = await prisma.staffProfile.create({
      data: {
        userId: billingUser.id,
        departmentId,
        employeeCode: "EMP-BIL-1",
        firstName: "Sophia",
        lastName: "Reyes",
        phone: "555-0104"
      }
    });

    const patUser = await prisma.user.create({
      data: { email: "pat@medicore.synthetic", passwordHash: "h", role: UserRole.PATIENT }
    });
    patientUserId = patUser.id;
    const patProfile = await prisma.patient.create({
      data: {
        userId: patUser.id,
        mrn: "SYN-MRN-100",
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
    patientId = patProfile.id;

    adminToken = signAccessToken({
      userId: "00000000-0000-4000-8000-000000000001",
      email: "admin@medicore.synthetic",
      role: UserRole.HOSPITAL_ADMIN,
      jti: "adm"
    });
    receptionistToken = signAccessToken({
      userId: "00000000-0000-4000-8000-000000000002",
      email: "rec@medicore.synthetic",
      role: UserRole.RECEPTIONIST,
      jti: "rec"
    });
    doctorToken = signAccessToken({
      userId: docUser.id,
      email: docUser.email,
      role: UserRole.DOCTOR,
      staffProfileId: doctorProfileId,
      departmentId,
      jti: "doc"
    });
    nurseToken = signAccessToken({
      userId: nurseUser.id,
      email: nurseUser.email,
      role: UserRole.NURSE,
      staffProfileId: nurseProfile.id,
      departmentId,
      jti: "nur"
    });
    labTechToken = signAccessToken({
      userId: labUser.id,
      email: labUser.email,
      role: UserRole.LAB_TECHNICIAN,
      staffProfileId: labProfile.id,
      departmentId,
      jti: "lab"
    });
    billingToken = signAccessToken({
      userId: billingUser.id,
      email: billingUser.email,
      role: UserRole.BILLING_OFFICER,
      staffProfileId: billingProfile.id,
      departmentId,
      jti: "bil"
    });
    patientToken = signAccessToken({
      userId: patUser.id,
      email: patUser.email,
      role: UserRole.PATIENT,
      patientProfileId: patientId,
      jti: "pat"
    });
  });

  it("prevents overlapping doctor bookings and duplicate patient bookings (Assessment 05)", async () => {
    const sched = await request(app)
      .post("/api/v1/schedules")
      .set("Authorization", `Bearer ${doctorToken}`)
      .send({
        doctorId: doctorProfileId,
        departmentId,
        dayOfWeek: 1,
        startTime: "09:00",
        endTime: "12:00",
        slotMinutes: 30
      });
    expect(sched.status).toBe(201);

    const appt1 = await request(app)
      .post("/api/v1/appointments")
      .set("Authorization", `Bearer ${receptionistToken}`)
      .send({
        patientId,
        doctorId: doctorProfileId,
        departmentId,
        startAt: "2026-12-21T09:00:00.000Z",
        endAt: "2026-12-21T09:30:00.000Z",
        reason: "Routine synthetic checkup"
      });
    expect(appt1.status).toBe(201);

    const overlap = await request(app)
      .post("/api/v1/appointments")
      .set("Authorization", `Bearer ${receptionistToken}`)
      .send({
        patientId,
        doctorId: doctorProfileId,
        departmentId,
        startAt: "2026-12-21T09:15:00.000Z",
        endAt: "2026-12-21T09:45:00.000Z",
        reason: "Overlapping booking"
      });
    expect(overlap.status).toBe(409);
    expect(overlap.body.error.code).toBe("DOCTOR_SCHEDULE_CONFLICT");

    const invalidTransition = await request(app)
      .patch(`/api/v1/appointments/${appt1.body.data.id}/status`)
      .set("Authorization", `Bearer ${receptionistToken}`)
      .send({ status: "COMPLETED" });
    expect(invalidTransition.status).toBe(422);
  });

  it("enforces consent, clinical encounter signing lock, lab verification, billing, FHIR & notifications", async () => {
    const appt = await request(app)
      .post("/api/v1/appointments")
      .set("Authorization", `Bearer ${receptionistToken}`)
      .send({
        patientId,
        doctorId: doctorProfileId,
        departmentId,
        startAt: "2026-12-22T10:00:00.000Z",
        endAt: "2026-12-22T10:30:00.000Z",
        reason: "Cardiology intake"
      });
    expect(appt.status).toBe(201);

    await request(app)
      .patch(`/api/v1/appointments/${appt.body.data.id}/status`)
      .set("Authorization", `Bearer ${receptionistToken}`)
      .send({ status: "CHECKED_IN" });

    // Without consent, doctor cannot open clinical encounter
    const noConsentEnc = await request(app)
      .post("/api/v1/encounters")
      .set("Authorization", `Bearer ${doctorToken}`)
      .send({ appointmentId: appt.body.data.id, chiefComplaint: "Synthetic chest check" });
    expect(noConsentEnc.status).toBe(403);
    expect(noConsentEnc.body.error.code).toBe("CONSENT_REQUIRED");

    // Grant consents for Doctor, Nurse, Lab, and FHIR
    for (const [role, scope] of [
      [UserRole.DOCTOR, "CLINICAL_READ"],
      [UserRole.NURSE, "CLINICAL_READ"],
      [UserRole.DOCTOR, "LAB_READ"],
      [UserRole.DOCTOR, "FHIR_EXPORT"]
    ] as const) {
      await request(app)
        .post("/api/v1/consents")
        .set("Authorization", `Bearer ${patientToken}`)
        .send({ granteeRole: role, scope, purpose: "Care workflow" });
    }

    const enc = await request(app)
      .post("/api/v1/encounters")
      .set("Authorization", `Bearer ${doctorToken}`)
      .send({ appointmentId: appt.body.data.id, chiefComplaint: "Synthetic chest check" });
    expect(enc.status).toBe(201);
    const encounterId = enc.body.data.id;

    // Nurse records triage vitals
    const triage = await request(app)
      .patch(`/api/v1/encounters/${encounterId}/triage`)
      .set("Authorization", `Bearer ${nurseToken}`)
      .send({ heartRateBpm: 72, temperatureC: 36.8 });
    expect(triage.status).toBe(200);

    // Doctor records diagnosis & prescription
    const dx = await request(app)
      .post(`/api/v1/diagnoses/encounters/${encounterId}/diagnoses`)
      .set("Authorization", `Bearer ${doctorToken}`)
      .send({ icd10Code: "Z00.00", description: "Routine general exam", isPrimary: true });
    expect(dx.status).toBe(201);

    const rx = await request(app)
      .post(`/api/v1/prescriptions/encounters/${encounterId}/prescriptions`)
      .set("Authorization", `Bearer ${doctorToken}`)
      .send({
        medicationName: "Synthetic Vitamin D",
        dosage: "1000 IU",
        frequency: "Daily",
        durationDays: 30
      });
    expect(rx.status).toBe(201);

    // Nurse cannot sign encounter (authorization)
    const nurseSign = await request(app)
      .post(`/api/v1/encounters/${encounterId}/sign`)
      .set("Authorization", `Bearer ${nurseToken}`);
    expect(nurseSign.status).toBe(403);

    // Doctor signs encounter -> locks edits
    const docSign = await request(app)
      .post(`/api/v1/encounters/${encounterId}/sign`)
      .set("Authorization", `Bearer ${doctorToken}`);
    expect(docSign.status).toBe(200);
    expect(docSign.body.data.status).toBe("SIGNED");

    const postSignTriage = await request(app)
      .patch(`/api/v1/encounters/${encounterId}/triage`)
      .set("Authorization", `Bearer ${nurseToken}`)
      .send({ heartRateBpm: 80 });
    expect(postSignTriage.status).toBe(409);

    // Lab workflow: Doctor orders -> Tech collects -> Tech submits -> Patient blocked before verify -> Tech verifies
    const labOrder = await request(app)
      .post("/api/v1/lab-orders")
      .set("Authorization", `Bearer ${doctorToken}`)
      .send({ encounterId, testCode: "CBC", testName: "Complete Blood Count" });
    expect(labOrder.status).toBe(201);
    const labId = labOrder.body.data.id;

    await request(app)
      .patch(`/api/v1/lab-orders/${labId}/status`)
      .set("Authorization", `Bearer ${labTechToken}`)
      .send({ status: "COLLECTED" });

    await request(app)
      .post(`/api/v1/lab-orders/${labId}/results`)
      .set("Authorization", `Bearer ${labTechToken}`)
      .send({ value: "14.2", unit: "g/dL", referenceRange: "12.0-16.0", abnormalFlag: "NORMAL" });

    const patientBeforeVerify = await request(app)
      .get(`/api/v1/lab-orders/${labId}`)
      .set("Authorization", `Bearer ${patientToken}`);
    expect(patientBeforeVerify.status).toBe(200);
    expect(patientBeforeVerify.body.data.results).toHaveLength(0);

    const verifyRes = await request(app)
      .post(`/api/v1/lab-orders/${labId}/verify`)
      .set("Authorization", `Bearer ${labTechToken}`);
    expect(verifyRes.status).toBe(200);

    const patientAfterVerify = await request(app)
      .get(`/api/v1/lab-orders/${labId}`)
      .set("Authorization", `Bearer ${patientToken}`);
    expect(patientAfterVerify.body.data.results).toHaveLength(1);

    // Billing workflow & overpayment failure path
    const invoiceRes = await request(app)
      .post("/api/v1/billing/invoices")
      .set("Authorization", `Bearer ${billingToken}`)
      .send({
        encounterId,
        items: [{ description: "Consultation", quantity: 1, unitPriceCents: 15000 }]
      });
    expect(invoiceRes.status).toBe(201);
    const invoiceId = invoiceRes.body.data.id;

    const overpay = await request(app)
      .post(`/api/v1/billing/invoices/${invoiceId}/payments`)
      .set("Authorization", `Bearer ${billingToken}`)
      .send({ amountCents: 20000, method: "CARD", reference: "TX-OVER" });
    expect(overpay.status).toBe(400);
    expect(overpay.body.error.code).toBe("OVERPAYMENT_REJECTED");

    const pay = await request(app)
      .post(`/api/v1/billing/invoices/${invoiceId}/payments`)
      .set("Authorization", `Bearer ${billingToken}`)
      .send({ amountCents: 15000, method: "CARD", reference: "TX-OK" });
    expect(pay.status).toBe(201);
    expect(pay.body.data.status).toBe("PAID");

    const voidPaid = await request(app)
      .post(`/api/v1/billing/invoices/${invoiceId}/void`)
      .set("Authorization", `Bearer ${billingToken}`);
    expect(voidPaid.status).toBe(409);

    // FHIR export & sync failure path
    const fhirExport = await request(app)
      .get(`/api/v1/fhir/Patient/${patientId}`)
      .set("Authorization", `Bearer ${doctorToken}`);
    expect(fhirExport.status).toBe(200);
    expect(fhirExport.body.data.resourceType).toBe("Patient");

    shouldFailFhir = true;
    const fhirFail = await request(app)
      .post(`/api/v1/fhir/sync/Patient/${patientId}`)
      .set("Authorization", `Bearer ${doctorToken}`);
    expect(fhirFail.status).toBe(502);
    expect(fhirFail.body.error.code).toBe("FHIR_SYNC_FAILED");

    // Notifications & sandbox outbox
    const patNotifs = await request(app)
      .get("/api/v1/notifications")
      .set("Authorization", `Bearer ${patientToken}`);
    expect(patNotifs.status).toBe(200);
    expect(patNotifs.body.data.length).toBeGreaterThanOrEqual(1);
    expect(patientUserId).toBeTruthy();

    const adminOutbox = await request(app)
      .get("/api/v1/notifications/sandbox-outbox")
      .set("Authorization", `Bearer ${adminToken}`);
    expect(adminOutbox.status).toBe(200);
  });
});
