# MediCore Incident Response Runbook

## Incident Categories & Severity
Supported categories (`IncidentCategory`): `CLINICAL_SAFETY`, `SECURITY`, `DATA_PRIVACY`, `SYSTEM`.  
Severities (`IncidentSeverity`): `LOW`, `MEDIUM`, `HIGH`, `CRITICAL`.

## Workflow State Machine
`OPEN -> TRIAGED -> INVESTIGATING -> CONTAINED -> RESOLVED -> CLOSED` (enforced server-side in `apps/api/src/modules/incidents/incident.routes.ts`).

## Response Procedures
1. **Detection & Reporting:** Any authenticated user reports an observation via `POST /api/v1/incidents` or the `/dashboard/incidents` console. All submissions are recorded in `audit_logs`.
2. **Containment for Token / Session Compromise:**
   - Trigger `POST /api/v1/auth/logout-all` for affected users or rely on automatic refresh-token reuse detection (`TOKEN_REUSE_DETECTED`), which revokes the entire `familyId` and invalidates active access tokens in Redis.
3. **Containment for AI Guardrail / Provider Anomalies:**
   - Set `AI_ENABLED=false` to immediately place the AI assistant into graceful degradation mode while keeping all core hospital APIs online.
4. **Evidence Preservation:** Query immutable `GET /api/v1/audit-logs` (Admin only) filtered by `correlationId`, `actorId`, or `resourceType`.
5. **Resolution & Post-Mortem:** Transition incident through `CONTAINED -> RESOLVED -> CLOSED` with documented `resolutionNotes`.
