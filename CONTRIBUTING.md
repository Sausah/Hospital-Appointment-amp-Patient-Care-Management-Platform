# Contributing to MediCore

## Engineering Standards
- **Synthetic Data Only:** Never commit real patient names, MRNs, PHI, or live credentials.
- **Monorepo Discipline:**
  - Keep shared enums and DTOs in `packages/shared-types`.
  - Keep shared Zod schemas in `packages/validation` so API and UI validation never drift.
- **Verification Before Commit:**
  1. `npm run build:packages`
  2. `npm run lint`
  3. `npm run typecheck`
  4. `npm run test`
  5. `ruff check app tests` and `pytest -v` in `apps/analytics`
- **Clinical AI Rule:** Any new AI tool that mutates state must declare `requires_hitl=True` and route through `AiToolApproval`. Never add autonomous diagnostic or prescribing behavior.
