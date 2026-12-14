# Architecture & Workflow Diagrams

## Appointment & Encounter Lifecycle

```mermaid
stateDiagram-v2
    [*] --> REQUESTED
    REQUESTED --> CONFIRMED
    REQUESTED --> CANCELLED
    CONFIRMED --> CHECKED_IN
    CONFIRMED --> CANCELLED
    CONFIRMED --> NO_SHOW
    CHECKED_IN --> IN_PROGRESS
    IN_PROGRESS --> COMPLETED
```

## Laboratory Verification Lifecycle

```mermaid
stateDiagram-v2
    [*] --> ORDERED
    ORDERED --> COLLECTED
    COLLECTED --> IN_PROGRESS
    IN_PROGRESS --> RESULTED
    RESULTED --> VERIFIED: "Lab Tech Verify (Releases to Patient)"
```

## Refresh Token Rotation & Reuse Detection

```mermaid
sequenceDiagram
    participant C as Client
    participant A as Express Auth API
    participant DB as PostgreSQL
    participant R as Redis / Revocation Store

    C->>A: POST /auth/refresh (Token T1)
    A->>DB: Lookup hash(T1)
    alt T1 is active
        A->>DB: Mark T1 replacedBy T2, revoke T1
        A-->>C: Return new Access + Refresh T2
    else T1 already revoked/replaced (Reuse Attack)
        A->>DB: Revoke all tokens in familyId
        A->>R: Set userRevokedBefore = now
        A-->>C: 401 TOKEN_REUSE_DETECTED
    end
```
