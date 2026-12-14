# MediCore Security Architecture

## Core Security Controls
1. **Password Security:** Argon2id hashing (`argon2.argon2id`) via `apps/api/src/modules/auth/auth.service.ts`; strong complexity enforced via `registerPatientAccountSchema` in `packages/validation`.
2. **Account Lockout & Rate Limiting:** 5 consecutive failed logins trigger a 15-minute account lock (`423 ACCOUNT_LOCKED`), reinforced by tiered Express rate limiting.
3. **JWT Lifecycle & Session Revocation:**
   - Short-lived HS256 Access Tokens (`15m`, unique `jti`).
   - SHA-256 hashed Refresh Tokens (`7d`) stored in `refresh_tokens` with `familyId` rotation.
   - Replay of any already-rotated refresh token triggers `TOKEN_REUSE_DETECTED`, revoking the entire `familyId` and updating user-level revocation timestamp in Redis / `TokenRevocationStore`.
4. **Least-Privilege RBAC, ReBAC & Consent Enforcement:**
   - `requireRole(...)` enforces role permissions across all 7 roles (`PATIENT`, `RECEPTIONIST`, `DOCTOR`, `NURSE`, `LAB_TECHNICIAN`, `BILLING_OFFICER`, `HOSPITAL_ADMIN`).
   - `assertPatientAccess(...)` (`apps/api/src/middleware/authorizePatient.ts`) prevents IDOR by verifying patient ownership, doctor/nurse care relationships, and active `Consent` records (`CLINICAL_READ`, `LAB_READ`, `BILLING_READ`, `AI_ASSIST`, `FHIR_EXPORT`).
5. **Immutable Audit History & PHI Redaction:**
   - `audit_logs` is protected by PostgreSQL trigger `trg_audit_logs_immutable` blocking `UPDATE` and `DELETE`.
   - Application loggers (`apps/api/src/lib/logger.ts`, `apps/analytics/app/core/logging.py`) and `sanitizeAuditMetadata` redact passwords, tokens, and clinical/PII keys.
6. **AI Security:** Prompt-injection filtering, cross-role pgvector predicates, consent gating, output safety filtering, and mandatory Human-in-the-Loop (HITL) approval before any state-changing MCP tool runs.
7. **Synthetic Data Policy:** Only synthetic records (`isSynthetic: true`) are seeded or permitted. No `.env` files or real credentials are committed.
