# MediCore System Architecture

## High-Level Topology

PostgreSQL 16 (`pgvector`) is the single authoritative system of record. Express (`apps/api`) owns transactional clinical/administrative writes, while FastAPI (`apps/analytics`) executes Pandas operational analytics and LangGraph agentic AI workflows.

```mermaid
flowchart TB
    Web["Next.js App Router (apps/web)"] -->|"REST + JWT Bearer"| Api["Express Primary API (apps/api)"]
    Web -->|"Analytics & SSE AI Chat"| Analytics["FastAPI Analytics & AI (apps/analytics)"]
    Api -->|"Prisma ORM"| PG[("PostgreSQL 16 + pgvector")]
    Api -->|"BullMQ & Revocation Cache"| Redis[("Redis 7")]
    Api -->|"Local Mock / Test Endpoint"| FHIR["FHIR R4 Mock Adapter"]
    Api -->|"Sandbox Outbox"| Notif["Email / SMS Sandbox"]
    Analytics -->|"Read KPIs & pgvector RAG"| PG
```

## Clinical & HITL AI Sequence Diagram

```mermaid
sequenceDiagram
    participant U as User (Role-Scoped)
    participant W as Next.js Web
    participant F as FastAPI LangGraph
    participant P as PostgreSQL (pgvector)

    U->>W: Submit AI chat request
    W->>F: POST /api/v1/ai/chat/stream (JWT)
    F->>F: Verify JWT & Prompt-Injection/Dx Guardrails
    F->>P: Verify AI_ASSIST consent & role-filtered pgvector search
    F->>F: Generate response or propose consequential MCP tool
    F-->>W: Stream SSE tokens + citations + PENDING approval card
    U->>W: Click "Approve & Execute"
    W->>F: POST /api/v1/ai/approvals/{id}/resolve
    F->>P: Record APPROVED & execute controlled tool
    F-->>W: Return EXECUTED summary
```

## Monorepo Boundaries
- `packages/shared-types`: Shared enums (`UserRole`, status state machines) and response envelopes.
- `packages/validation`: Shared Zod schemas consumed by both Express middleware and React Hook Form resolvers.
- `packages/config`: Shared TypeScript and ESLint 9 configurations.
