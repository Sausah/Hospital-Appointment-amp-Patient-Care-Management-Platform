# MediCore Testing & Verification Guide

## Test Layers
1. **Express API Unit, Integration, Auth & Failure-Path Suites (`apps/api/src/tests/`):**
   - `health.test.ts`: `/health`, DB-down `503` failure path, `404` envelope, env validation.
   - `auth_security.test.ts`: Argon2id validation, refresh-token rotation + reuse family revocation, 5-attempt lockout, JTI logout revocation, cross-patient IDOR `403`, audit log RBAC, consent grant/revoke, incident transitions.
   - `clinical_ops.test.ts`: Doctor overlap `409`, encounter signing lock `409`, lab verification gate, billing overpayment `400`, void paid block `409`, FHIR export + failure path `502`, sandbox notifications.
   - Run: `npm --workspace=@medicore/api run test`
2. **Next.js Frontend Component & Form Suites (`apps/web/src/test/`):**
   - `smoke.test.tsx`: 7-role home page rendering.
   - `frontend.test.tsx`: Role-filtered sidebar nav, accessible RHF+Zod login validation, HITL approval card callbacks, loading/empty/error/success states.
   - Run: `npm --workspace=@medicore/web run test`
3. **FastAPI Analytics, AI Guardrails & Golden Eval Suites (`apps/analytics/tests/`):**
   - `test_health.py`: Health & feature-flag contracts, PHI/token log redaction.
   - `test_analytics_and_ai.py`: Pandas KPI calculations, analytics RBAC, cross-role RAG isolation, `AI_ASSIST` consent block, HITL tool gating & approval execution, SSE streaming, feedback, `AI_ENABLED=false` & timeout fallbacks, and 5-case golden eval regression (`tests/ai-evaluation/golden_dataset.json`).
   - Run: `apps/analytics/.venv/Scripts/pytest.exe apps/analytics/tests -v` (or `pytest -v` inside `apps/analytics`)
4. **Cross-Service Contract & Security Static Tests (`tests/integration/`, `tests/security/`):**
   - Run: `node --test tests/integration/cross_service_contract.test.mjs tests/security/security_matrix_check.test.mjs`
5. **Playwright E2E (`tests/e2e/medicore.spec.ts`):**
   - Requires running Web (`:3000`) and API (`:4000`) services with PostgreSQL + Redis.
   - Run: `npx playwright test --config=tests/e2e/playwright.config.ts`
