# MediCore Database Design

Authoritative schema: [schema.prisma](apps/api/prisma/schema.prisma)  
Post-migration security SQL: [post_migrate_security.sql](apps/api/prisma/sql/post_migrate_security.sql)

## Entity Relationship Diagram

```mermaid
erDiagram
    User ||--o| Patient : "patientProfile"
    User ||--o| StaffProfile : "staffProfile"
    User ||--o{ RefreshToken : "owns"
    User ||--o{ AuditLog : "performs"
    User ||--o{ Notification : "receives"
    User ||--o{ AiConversation : "initiates"

    Department ||--o{ StaffProfile : "employs"
    Department ||--o{ DoctorSchedule : "hosts"
    Department ||--o{ Appointment : "schedules"

    StaffProfile ||--o{ DoctorSchedule : "defines"
    StaffProfile ||--o{ Appointment : "attends"
    StaffProfile ||--o{ ClinicalEncounter : "conducts"

    Patient ||--o{ Appointment : "books"
    Patient ||--o{ ClinicalEncounter : "undergoes"
    Patient ||--o{ Consent : "grants"
    Patient ||--o{ LabOrder : "subject"
    Patient ||--o{ Invoice : "billed"

    Appointment ||--o| ClinicalEncounter : "opens"
    ClinicalEncounter ||--o{ Diagnosis : "records"
    ClinicalEncounter ||--o{ Prescription : "issues"
    ClinicalEncounter ||--o{ LabOrder : "orders"
    ClinicalEncounter ||--o{ Invoice : "generates"

    LabOrder ||--o{ LabResult : "produces"
    Invoice ||--o{ InvoiceItem : "contains"
    Invoice ||--o{ Payment : "settled_by"

    KnowledgeDocument ||--o{ DocumentEmbedding : "chunked_into"
    AiConversation ||--o{ AiMessage : "contains"
    AiMessage ||--o{ AiToolApproval : "requests"
    AiMessage ||--o| AiFeedback : "rated_by"
```

## Key Database Guarantees
1. **Immutable Audit Trail:** `trg_audit_logs_immutable` executes `prevent_audit_log_mutation()` before `UPDATE` or `DELETE` on `audit_logs`, raising an exception on any tampering attempt.
2. **pgvector HNSW Index:** `document_embeddings.embedding` uses `vector(384)` with `vector_cosine_ops` HNSW indexing (`idx_document_embeddings_hnsw`).
3. **Money Precision:** All invoice amounts, taxes, line totals, and payments are stored in integer cents (`subtotal_cents`, `tax_cents`, `total_cents`, `balance_due_cents`, `amount_cents`) to avoid floating-point rounding drift.
4. **Refresh Token Families:** `refresh_tokens` stores SHA-256 `token_hash`, `family_id`, `revoked_at`, and `replaced_by_id` to detect token reuse attacks.
