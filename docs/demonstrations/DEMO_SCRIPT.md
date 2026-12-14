# MediCore Platform Demonstration Script (Synthetic Data Only)

1. **Infrastructure Startup:**
   - Start PostgreSQL (`pgvector:pg16`) and Redis via `docker compose -f infrastructure/docker/docker-compose.yml up -d postgres redis`.
   - Apply Prisma migrations (`db:migrate`), `apps/api/prisma/sql/post_migrate_security.sql`, and synthetic seed (`db:seed`).
2. **Patient Consent & Appointment Flow (`PATIENT` / `RECEPTIONIST`):**
   - Sign in as `patient.alex@medicore.synthetic`, navigate to `/dashboard/patients/<id>`, inspect or grant `CLINICAL_READ` and `AI_ASSIST` consent for `DOCTOR`.
   - Book an appointment in `/dashboard/appointments` and observe overlap protection if attempting to double-book the same slot.
3. **Clinical Encounter & Lab Verification (`NURSE` -> `DOCTOR` -> `LAB_TECHNICIAN`):**
   - Check in appointment as Receptionist (`reception@medicore.synthetic`), record vitals as Nurse (`nurse.cardio@medicore.synthetic`), record ICD-10 diagnosis, prescription, and lab order as Doctor (`doctor.cardio@medicore.synthetic`), then Sign & Lock encounter.
   - Process and verify lab order as Lab Tech (`labtech@medicore.synthetic`); confirm result becomes visible to patient only after `VERIFIED`.
4. **Billing & Guardrailed AI HITL (`BILLING_OFFICER` / `HOSPITAL_ADMIN`):**
   - Issue invoice and record payment as Billing Officer (`billing@medicore.synthetic`), verifying overpayment rejection.
   - Open `/dashboard/ai`, ask a booking question to observe the **HITL Approval Card** (`PENDING` -> `Approve & Execute`), and test a diagnosis prompt to confirm safe refusal.
   - Inspect `/dashboard/audit` and `/dashboard/analytics` as Hospital Admin (`admin@medicore.synthetic`).
