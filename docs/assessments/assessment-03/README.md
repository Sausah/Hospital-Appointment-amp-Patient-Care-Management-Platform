# Assessment 03: RBAC, ReBAC & IDOR Protection
- **Implementation:** [auth.ts](file:///c:/Users/saurabh/OneDrive/Desktop/project_3/apps/api/src/middleware/auth.ts), [authorizePatient.ts](file:///c:/Users/saurabh/OneDrive/Desktop/project_3/apps/api/src/middleware/authorizePatient.ts).
- **Controls:** 7-role least-privilege RBAC, patient-derived identity enforcement, doctor/nurse care-relationship checks, consent scope gating, and cross-patient IDOR blocking.
- **Verified Tests:** [auth_security.test.ts](file:///c:/Users/saurabh/OneDrive/Desktop/project_3/apps/api/src/tests/auth_security.test.ts) & [clinical_ops.test.ts](file:///c:/Users/saurabh/OneDrive/Desktop/project_3/apps/api/src/tests/clinical_ops.test.ts).
