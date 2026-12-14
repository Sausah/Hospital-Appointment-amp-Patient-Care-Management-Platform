# Assessment 01: Architecture, Monorepo, Infrastructure & Database Core

## Scope & Design Decisions
- **Monorepo:** npm workspaces separating `apps/web` (Next.js App Router), `apps/api` (Express + Prisma), `apps/analytics` (FastAPI + Pandas + LangGraph), and shared packages (`packages/config`, `packages/shared-types`, `packages/validation`).
- **Authoritative System of Record:** PostgreSQL 16 + `pgvector` via Prisma ORM (`apps/api/prisma/schema.prisma`), covering all 18 core modules, 7 user roles, `Consent`, `AuditLog` (with DB-level immutability trigger in `apps/api/prisma/sql/post_migrate_security.sql`), and `DocumentEmbedding` (`vector(384)`).
- **AI & Agentic Extension:** Dedicated FastAPI boundary (`apps/analytics`) with feature flags (`AI_ENABLED`, `AI_PROVIDER=mock_deterministic`), explicit `diagnosticGenerationAllowed: false` health contract, and PHI/token redaction in structured logs.

## Verification Checklist
- [x] `npm run build:packages` succeeded (`@medicore/shared-types`, `@medicore/validation`)
- [x] `npm --workspace=@medicore/api run db:validate` & `db:generate` succeeded (Prisma Client `v6.19.3`)
- [x] `npm run lint` passed across all 4 Node workspaces (`api`, `web`, `shared-types`, `validation`)
- [x] `npm run typecheck` passed across all 4 Node workspaces
- [x] `npm --workspace=@medicore/api run build` and `npm --workspace=@medicore/web run build` succeeded
- [x] `npm run test` passed (`@medicore/api`: 4/4 tests in `src/tests/health.test.ts`; `@medicore/web`: 1/1 test in `src/test/smoke.test.tsx`)
- [x] FastAPI `ruff check` (`All checks passed!`) and `pytest` (`3 passed in 0.47s` in `apps/analytics/tests/test_health.py`) passed
- [ ] Live PostgreSQL `prisma migrate` & `prisma/seed.ts` execution (deferred until PostgreSQL/Docker service is started)

## Evidence Recorded
- Schema & seed: [schema.prisma](file:///c:/Users/saurabh/OneDrive/Desktop/project_3/apps/api/prisma/schema.prisma), [seed.ts](file:///c:/Users/saurabh/OneDrive/Desktop/project_3/apps/api/prisma/seed.ts), [post_migrate_security.sql](file:///c:/Users/saurabh/OneDrive/Desktop/project_3/apps/api/prisma/sql/post_migrate_security.sql)
- Docker & CI: [docker-compose.yml](file:///c:/Users/saurabh/OneDrive/Desktop/project_3/infrastructure/docker/docker-compose.yml), [ci.yml](file:///c:/Users/saurabh/OneDrive/Desktop/project_3/.github/workflows/ci.yml)
- Health & failure-path tests: [health.test.ts](file:///c:/Users/saurabh/OneDrive/Desktop/project_3/apps/api/src/tests/health.test.ts), [test_health.py](file:///c:/Users/saurabh/OneDrive/Desktop/project_3/apps/analytics/tests/test_health.py), [smoke.test.tsx](file:///c:/Users/saurabh/OneDrive/Desktop/project_3/apps/web/src/test/smoke.test.tsx)
