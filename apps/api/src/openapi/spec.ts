export const openApiSpec = {
  openapi: "3.0.3",
  info: {
    title: "MediCore Primary Business API",
    version: "1.0.0",
    description:
      "REST API for MediCore Hospital, Appointment & Patient Care Management Platform. Uses synthetic patient records only. External FHIR and Email/SMS integrations default to local mock/sandbox adapters."
  },
  servers: [{ url: "http://localhost:4000/api/v1", description: "Local Development" }],
  components: {
    securitySchemes: {
      bearerAuth: { type: "http", scheme: "bearer", bearerFormat: "JWT" }
    }
  },
  security: [{ bearerAuth: [] }],
  paths: {
    "/auth/register": { post: { tags: ["Auth"], security: [], summary: "Register synthetic patient account" } },
    "/auth/login": { post: { tags: ["Auth"], security: [], summary: "Login with email & password" } },
    "/auth/refresh": { post: { tags: ["Auth"], security: [], summary: "Rotate refresh token with reuse detection" } },
    "/auth/logout": { post: { tags: ["Auth"], summary: "Revoke active session tokens" } },
    "/auth/logout-all": { post: { tags: ["Auth"], summary: "Revoke all active sessions for current user" } },
    "/auth/me": { get: { tags: ["Auth"], summary: "Get authenticated user context" } },
    "/patients": { get: { tags: ["Patients"], summary: "List patients (role/relationship scoped)" }, post: { tags: ["Patients"], summary: "Register synthetic patient" } },
    "/patients/{id}": { get: { tags: ["Patients"], summary: "Get patient (IDOR & consent guarded)" }, patch: { tags: ["Patients"], summary: "Update patient demographics" } },
    "/departments": { get: { tags: ["Departments"], summary: "List departments" }, post: { tags: ["Departments"], summary: "Create department (Admin)" } },
    "/staff": { get: { tags: ["Staff"], summary: "List staff" }, post: { tags: ["Staff"], summary: "Create staff user & profile (Admin)" } },
    "/schedules": { post: { tags: ["Schedules"], summary: "Create doctor schedule window" } },
    "/schedules/doctor/{doctorId}/available-slots": { get: { tags: ["Schedules"], summary: "Compute unbooked slots for date" } },
    "/appointments": { get: { tags: ["Appointments"], summary: "List role-scoped appointments" }, post: { tags: ["Appointments"], summary: "Book appointment with overlap & duplicate guard" } },
    "/appointments/{id}/status": { patch: { tags: ["Appointments"], summary: "Transition appointment status" } },
    "/appointments/{id}/reschedule": { post: { tags: ["Appointments"], summary: "Reschedule appointment with conflict check" } },
    "/encounters": { post: { tags: ["Encounters"], summary: "Open clinical encounter" } },
    "/encounters/{id}": { get: { tags: ["Encounters"], summary: "Get encounter (consent & ReBAC guarded)" } },
    "/encounters/{id}/triage": { patch: { tags: ["Encounters"], summary: "Record triage vitals (Nurse/Doctor)" } },
    "/encounters/{id}/sign": { post: { tags: ["Encounters"], summary: "Sign & lock encounter (Doctor)" } },
    "/diagnoses/encounters/{encounterId}/diagnoses": { post: { tags: ["Diagnoses"], summary: "Record ICD-10 diagnosis (Doctor)" }, get: { tags: ["Diagnoses"], summary: "List encounter diagnoses" } },
    "/prescriptions/encounters/{encounterId}/prescriptions": { post: { tags: ["Prescriptions"], summary: "Issue prescription (Doctor)" } },
    "/prescriptions/patient/{patientId}": { get: { tags: ["Prescriptions"], summary: "List patient prescriptions" } },
    "/lab-orders": { get: { tags: ["Laboratory"], summary: "List lab orders (hides unverified results from patients)" }, post: { tags: ["Laboratory"], summary: "Create lab order (Doctor)" } },
    "/lab-orders/{id}/status": { patch: { tags: ["Laboratory"], summary: "Update lab order workflow status" } },
    "/lab-orders/{id}/results": { post: { tags: ["Laboratory"], summary: "Submit lab result (Lab Tech)" } },
    "/lab-orders/{id}/verify": { post: { tags: ["Laboratory"], summary: "Verify & release lab result (Lab Tech)" } },
    "/billing/invoices": { get: { tags: ["Billing"], summary: "List invoices" }, post: { tags: ["Billing"], summary: "Issue invoice" } },
    "/billing/invoices/{id}/payments": { post: { tags: ["Billing"], summary: "Record payment with overpayment check" } },
    "/billing/invoices/{id}/void": { post: { tags: ["Billing"], summary: "Void unpaid invoice" } },
    "/consents": { post: { tags: ["Consents"], summary: "Grant granular consent" } },
    "/consents/patient/{patientId}": { get: { tags: ["Consents"], summary: "List patient consents" } },
    "/consents/{id}/revoke": { patch: { tags: ["Consents"], summary: "Revoke consent" } },
    "/audit-logs": { get: { tags: ["Audit Logs"], summary: "Query immutable audit logs (Admin)" } },
    "/incidents": { get: { tags: ["Incidents"], summary: "List incidents" }, post: { tags: ["Incidents"], summary: "Report incident" } },
    "/incidents/{id}/status": { patch: { tags: ["Incidents"], summary: "Transition incident workflow (Admin)" } },
    "/fhir/Patient/{id}": { get: { tags: ["FHIR"], summary: "Export FHIR R4 Patient (consent guarded)" } },
    "/fhir/Encounter/{id}": { get: { tags: ["FHIR"], summary: "Export FHIR R4 Encounter (consent guarded)" } },
    "/fhir/sync/{resourceType}/{id}": { post: { tags: ["FHIR"], summary: "Sync resource to local mock/test FHIR server" } },
    "/notifications": { get: { tags: ["Notifications"], summary: "List current user notifications" } },
    "/notifications/sandbox-outbox": { get: { tags: ["Notifications"], summary: "Inspect sandbox email/SMS outbox (Admin)" } }
  }
} as const;
