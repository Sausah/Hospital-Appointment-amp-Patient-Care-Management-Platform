# MediCore AI & Agentic Engineering Documentation

## Safety Contract (Non-Diagnostic Guarantee)
MediCore's FastAPI AI and Operational Analytics service **never independently generates medical diagnoses or treatment/medication recommendations** (`diagnosticGenerationAllowed: false`). It is strictly restricted to administrative workflows, SOP policy citations, operational KPIs, and consented record summarization.

## Architecture Components
1. **Provider Abstraction (`apps/analytics/app/ai/providers/`):**
   - `LLMProvider` protocol supporting `MockDeterministicProvider` (zero-network deterministic test/dev provider) and `OpenAICompatibleProvider` (configurable timeouts via `AI_TIMEOUT_SECONDS` and bounded retries via `AI_MAX_RETRIES`).
2. **Versioned Prompts (`apps/analytics/app/ai/prompts/registry.py`):**
   - Explicit `v1` and `v2` prompt templates embedding non-diagnostic and source-citation directives.
3. **Safety Guardrails (`apps/analytics/app/ai/security/guardrails.py`):**
   - `check_user_input`: Blocks prompt injections (`PROMPT_INJECTION_BLOCKED`) and diagnostic/prescribing requests (`CLINICAL_DIAGNOSIS_PROHIBITED`).
   - `check_model_output`: Scans responses (`UNSAFE_CLINICAL_OUTPUT_FILTERED`) before persisting or streaming.
4. **Role & Consent-Aware RAG (`apps/analytics/app/ai/rag/`):**
   - 384-dim embeddings stored in `document_embeddings` (`pgvector`) with cosine similarity filtering (`score > 0.1`), `access_roles` enforcement, department scoping, and `AI_ASSIST` consent + IDOR checks.
5. **LangGraph Stateful Agent & HITL (`apps/analytics/app/ai/graph/agent.py`, `app/ai/tools/mcp_tools.py`):**
   - Graph flow: `security_gate -> rag_retrieve -> generate -> output_safety_guard -> persist`.
   - Consequential MCP tools (`propose_appointment_booking`, `propose_incident_report`) pause in `PENDING` state inside `ai_tool_approvals` until resolved via `POST /api/v1/ai/approvals/{id}/resolve`.
6. **Graceful Degradation:** Setting `AI_ENABLED=false` or encountering provider timeouts falls back cleanly without disrupting clinical/admin operations.
7. **Evaluation Framework:** [golden_dataset.json](tests/ai-evaluation/golden_dataset.json) is executed on every test run via `apps/analytics/tests/test_analytics_and_ai.py`.
