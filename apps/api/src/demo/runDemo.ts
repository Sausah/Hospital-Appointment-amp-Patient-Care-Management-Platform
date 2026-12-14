import type { Prisma } from "@prisma/client";
import { UserRole } from "@medicore/shared-types";
import { createApp } from "../app.js";
import { env } from "../config/env.js";
import { InMemoryRevocationStore } from "../lib/redis.js";
import { signAccessToken } from "../lib/tokens.js";
import { createMockPrisma } from "../tests/helpers/mockPrisma.js";

async function callJson(baseUrl: string, path: string, init: RequestInit = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init.headers ?? {})
    }
  });
  const body = (await res.json()) as Record<string, unknown>;
  return { status: res.status, body };
}

async function run() {
  const port = Number(process.env.DEMO_API_PORT ?? 4099);
  const prisma = createMockPrisma();
  const app = createApp({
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
    }
  });

  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const s = app.listen(port, "127.0.0.1", () => resolve(s));
  });

  const baseUrl = `http://127.0.0.1:${port}/api/v1`;
  console.warn("=== MediCore End-to-End Synthetic Demo (In-Memory Store; PostgreSQL offline) ===");

  try {
    // Seed department & staff profiles
    const dept = await prisma.department.create({ data: { code: "CARD", name: "Cardiology" } });
    const createStaff = async (role: UserRole, email: string, first: string, last: string, code: string) => {
      const u = await prisma.user.create({ data: { email, passwordHash: "demo", role } });
      const s = await prisma.staffProfile.create({
        data: { userId: u.id, departmentId: dept.id, employeeCode: code, firstName: first, lastName: last, phone: "+1-555-0100" }
      });
      const token = signAccessToken({
        userId: u.id,
        email,
        role,
        staffProfileId: s.id,
        departmentId: dept.id,
        jti: `demo-${code}`
      });
      return { user: u, profile: s, token };
    };

    const admin = await createStaff(UserRole.HOSPITAL_ADMIN, "admin@medicore.synthetic", "Elena", "Vance", "EMP-ADM");
    const rec = await createStaff(UserRole.RECEPTIONIST, "rec@medicore.synthetic", "Marcus", "Chen", "EMP-REC");
    const doc = await createStaff(UserRole.DOCTOR, "doc@medicore.synthetic", "Priya", "Nair", "EMP-DOC");
    const nurse = await createStaff(UserRole.NURSE, "nurse@medicore.synthetic", "Hannah", "Brooks", "EMP-NUR");
    const lab = await createStaff(UserRole.LAB_TECHNICIAN, "lab@medicore.synthetic", "Devon", "Patel", "EMP-LAB");
    const bill = await createStaff(UserRole.BILLING_OFFICER, "bill@medicore.synthetic", "Sophia", "Reyes", "EMP-BIL");

    // 1. Register synthetic patient
    const reg = await callJson(baseUrl, "/auth/register", {
      method: "POST",
      body: JSON.stringify({
        email: "alex.demo@medicore.synthetic",
        password: "MediCore#Synthetic2026!",
        firstName: "Alex",
        lastName: "Mercer",
        dateOfBirth: "1988-05-14",
        gender: "NON_BINARY",
        phone: "+1-555-0199",
        address: "100 Synthetic Care Way",
        emergencyContactName: "Jordan Mercer",
        emergencyContactPhone: "+1-555-0198"
      })
    });
    const patToken = (reg.body.data as { accessToken: string }).accessToken;
    const patientId = (reg.body.data as { user: { patientProfileId: string } }).user.patientProfileId;
    console.warn(`[1] Patient Registered: HTTP ${reg.status} (patientId=${patientId})`);

    // 2. Grant granular consents
    for (const [granteeRole, scope] of [
      [UserRole.DOCTOR, "CLINICAL_READ"],
      [UserRole.NURSE, "CLINICAL_READ"],
      [UserRole.DOCTOR, "FHIR_EXPORT"]
    ] as const) {
      await callJson(baseUrl, "/consents", {
        method: "POST",
        headers: { Authorization: `Bearer ${patToken}` },
        body: JSON.stringify({ granteeRole, scope, purpose: "Demo care workflow" })
      });
    }
    console.warn("[2] Patient Consents Granted: CLINICAL_READ (Doctor/Nurse), FHIR_EXPORT (Doctor)");

    // 3. Appointment booking + overlap protection + check-in
    const appt1 = await callJson(baseUrl, "/appointments", {
      method: "POST",
      headers: { Authorization: `Bearer ${rec.token}` },
      body: JSON.stringify({
        patientId,
        doctorId: doc.profile.id,
        departmentId: dept.id,
        startAt: "2026-12-22T10:00:00.000Z",
        endAt: "2026-12-22T10:30:00.000Z",
        reason: "Cardiology checkup"
      })
    });
    const apptId = (appt1.body.data as { id: string }).id;

    const conflict = await callJson(baseUrl, "/appointments", {
      method: "POST",
      headers: { Authorization: `Bearer ${rec.token}` },
      body: JSON.stringify({
        patientId,
        doctorId: doc.profile.id,
        departmentId: dept.id,
        startAt: "2026-12-22T10:15:00.000Z",
        endAt: "2026-12-22T10:45:00.000Z",
        reason: "Conflicting slot"
      })
    });
    await callJson(baseUrl, `/appointments/${apptId}/status`, {
      method: "PATCH",
      headers: { Authorization: `Bearer ${rec.token}` },
      body: JSON.stringify({ status: "CHECKED_IN" })
    });
    console.warn(
      `[3] Appointment Booked (HTTP ${appt1.status}), Overlap Blocked (HTTP ${conflict.status} ${(conflict.body.error as { code: string }).code}), Checked In`
    );

    // 4. Clinical encounter -> Nurse triage -> Doctor diagnosis/Rx -> Sign & Lock
    const enc = await callJson(baseUrl, "/encounters", {
      method: "POST",
      headers: { Authorization: `Bearer ${doc.token}` },
      body: JSON.stringify({ appointmentId: apptId, chiefComplaint: "Routine synthetic cardiac review" })
    });
    const encounterId = (enc.body.data as { id: string }).id;

    await callJson(baseUrl, `/encounters/${encounterId}/triage`, {
      method: "PATCH",
      headers: { Authorization: `Bearer ${nurse.token}` },
      body: JSON.stringify({ heartRateBpm: 72, temperatureC: 36.7 })
    });
    await callJson(baseUrl, `/diagnoses/encounters/${encounterId}/diagnoses`, {
      method: "POST",
      headers: { Authorization: `Bearer ${doc.token}` },
      body: JSON.stringify({ icd10Code: "Z00.00", description: "Routine exam", isPrimary: true })
    });
    await callJson(baseUrl, `/prescriptions/encounters/${encounterId}/prescriptions`, {
      method: "POST",
      headers: { Authorization: `Bearer ${doc.token}` },
      body: JSON.stringify({ medicationName: "Synthetic Vitamin D", dosage: "1000 IU", frequency: "Daily", durationDays: 30 })
    });
    const signed = await callJson(baseUrl, `/encounters/${encounterId}/sign`, {
      method: "POST",
      headers: { Authorization: `Bearer ${doc.token}` }
    });
    const lockedEdit = await callJson(baseUrl, `/encounters/${encounterId}/triage`, {
      method: "PATCH",
      headers: { Authorization: `Bearer ${nurse.token}` },
      body: JSON.stringify({ heartRateBpm: 80 })
    });
    console.warn(
      `[4] Encounter Signed (HTTP ${signed.status}), Post-Sign Edit Blocked (HTTP ${lockedEdit.status})`
    );

    // 5. Lab workflow
    const labOrder = await callJson(baseUrl, "/lab-orders", {
      method: "POST",
      headers: { Authorization: `Bearer ${doc.token}` },
      body: JSON.stringify({ encounterId, testCode: "CBC", testName: "Complete Blood Count" })
    });
    const labId = (labOrder.body.data as { id: string }).id;
    await callJson(baseUrl, `/lab-orders/${labId}/status`, {
      method: "PATCH",
      headers: { Authorization: `Bearer ${lab.token}` },
      body: JSON.stringify({ status: "COLLECTED" })
    });
    await callJson(baseUrl, `/lab-orders/${labId}/results`, {
      method: "POST",
      headers: { Authorization: `Bearer ${lab.token}` },
      body: JSON.stringify({ value: "14.2", unit: "g/dL", abnormalFlag: "NORMAL" })
    });
    const verifiedLab = await callJson(baseUrl, `/lab-orders/${labId}/verify`, {
      method: "POST",
      headers: { Authorization: `Bearer ${lab.token}` }
    });
    console.warn(`[5] Lab Order Verified & Released: HTTP ${verifiedLab.status}`);

    // 6. Billing + overpayment guard
    const inv = await callJson(baseUrl, "/billing/invoices", {
      method: "POST",
      headers: { Authorization: `Bearer ${bill.token}` },
      body: JSON.stringify({ encounterId, items: [{ description: "Cardiology Visit", quantity: 1, unitPriceCents: 15000 }] })
    });
    const invoiceId = (inv.body.data as { id: string }).id;
    const overpay = await callJson(baseUrl, `/billing/invoices/${invoiceId}/payments`, {
      method: "POST",
      headers: { Authorization: `Bearer ${bill.token}` },
      body: JSON.stringify({ amountCents: 20000, method: "CARD", reference: "DEMO-OVER" })
    });
    const paid = await callJson(baseUrl, `/billing/invoices/${invoiceId}/payments`, {
      method: "POST",
      headers: { Authorization: `Bearer ${bill.token}` },
      body: JSON.stringify({ amountCents: 15000, method: "CARD", reference: "DEMO-OK" })
    });
    console.warn(
      `[6] Invoice Paid (HTTP ${paid.status} ${(paid.body.data as { status: string }).status}), Overpayment Blocked (HTTP ${overpay.status})`
    );

    // 7. FHIR mock sync + Audit logs
    const fhir = await callJson(baseUrl, `/fhir/sync/Patient/${patientId}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${doc.token}` }
    });
    const audits = await callJson(baseUrl, "/audit-logs?page=1&limit=50", {
      headers: { Authorization: `Bearer ${admin.token}` }
    });
    console.warn(
      `[7] FHIR Sync (HTTP ${fhir.status}, mode=${(fhir.body.data as { mode: string }).mode}, liveExternal=${(fhir.body.data as { liveExternal: boolean }).liveExternal}), Audit Trail Entries=${(audits.body.meta as { total: number }).total}`
    );

    // 8. Export context for Python FastAPI HITL callback demo if requested
    if (process.env.KEEP_OPEN_FOR_PYTHON === "1") {
      console.warn(
        `DEMO_READY:${JSON.stringify({ apiUrl: `http://127.0.0.1:${port}`, patToken, adminToken: admin.token, patientId, secret: env.INTERNAL_SERVICE_SECRET })}`
      );
      await new Promise((r) => setTimeout(r, 4000));
    }
  } finally {
    server.close();
  }
}

run().catch((err) => {
  console.error("Demo failed:", err);
  process.exit(1);
});
