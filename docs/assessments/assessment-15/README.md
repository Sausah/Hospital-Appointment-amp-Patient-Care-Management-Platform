# Assessment 15: Operational Analytics, Frontend UX, CI/CD & E2E

## Implementation
- **Operational Analytics:** [service.py](file:///c:/Users/saurabh/OneDrive/Desktop/project_3/apps/analytics/app/analytics/service.py), [analytics.py](file:///c:/Users/saurabh/OneDrive/Desktop/project_3/apps/analytics/app/api/analytics.py) (Pandas KPIs, role-scoped, `diagnosticGenerationAllowed: false`).
- **Next.js App Router Frontend:** 7-role dashboards, sidebar nav, appointment calendar, patient profile & consent manager, clinical/lab/billing consoles, audit & analytics views, and streaming AI HITL UI in `apps/web/src/app/`.
- **CI/CD & E2E:** [ci.yml](file:///c:/Users/saurabh/OneDrive/Desktop/project_3/.github/workflows/ci.yml), [playwright.config.ts](file:///c:/Users/saurabh/OneDrive/Desktop/project_3/tests/e2e/playwright.config.ts), [medicore.spec.ts](file:///c:/Users/saurabh/OneDrive/Desktop/project_3/tests/e2e/medicore.spec.ts).

## Verification
- Frontend lint, typecheck, `next build`, and 5/5 React Testing Library tests verified.
- Analytics Ruff + Pytest verified.
- Cross-service OpenAPI/Docker/security contract tests verified.
- Playwright E2E spec authored; live browser execution requires running PostgreSQL, Redis, API, and Web servers.
