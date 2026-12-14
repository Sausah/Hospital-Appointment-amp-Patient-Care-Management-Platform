# Assessment 06: Clinical Encounters, Diagnoses & Prescriptions
- **Implementation:** [encounter.routes.ts](file:///c:/Users/saurabh/OneDrive/Desktop/project_3/apps/api/src/modules/encounters/encounter.routes.ts), [diagnosis.routes.ts](file:///c:/Users/saurabh/OneDrive/Desktop/project_3/apps/api/src/modules/diagnoses/diagnosis.routes.ts), [prescription.routes.ts](file:///c:/Users/saurabh/OneDrive/Desktop/project_3/apps/api/src/modules/prescriptions/prescription.routes.ts).
- **Controls:** Consent-gated encounter access, nurse/doctor triage vitals, doctor-only diagnosis/prescription/signing, post-sign immutability (`409 ENCOUNTER_LOCKED`).
- **Verified Tests:** [clinical_ops.test.ts](file:///c:/Users/saurabh/OneDrive/Desktop/project_3/apps/api/src/tests/clinical_ops.test.ts).
