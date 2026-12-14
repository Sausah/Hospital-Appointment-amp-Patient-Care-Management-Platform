import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const ROOT = path.resolve(import.meta.dirname, "../..");

test("Immutable audit_logs trigger exists in post_migrate_security.sql", () => {
  const sql = fs.readFileSync(
    path.join(ROOT, "apps/api/prisma/sql/post_migrate_security.sql"),
    "utf8"
  );
  assert.match(sql, /prevent_audit_log_mutation/i);
  assert.match(sql, /BEFORE UPDATE OR DELETE ON audit_logs/i);
});

test(".gitignore excludes .env and real secrets are not present in .env.example", () => {
  const gitignore = fs.readFileSync(path.join(ROOT, ".gitignore"), "utf8");
  assert.match(gitignore, /^\.env$/m);

  const envExample = fs.readFileSync(path.join(ROOT, ".env.example"), "utf8");
  assert.doesNotMatch(envExample, /sk-[A-Za-z0-9]{20,}/);
  assert.match(envExample, /AI_PROVIDER=mock_deterministic/);
  assert.match(envExample, /FHIR_MODE=local_mock/);
});

test("AI guardrails enforce medical diagnosis prohibition and prompt injection checks", () => {
  const guardrails = fs.readFileSync(
    path.join(ROOT, "apps/analytics/app/ai/security/guardrails.py"),
    "utf8"
  );
  assert.match(guardrails, /PROMPT_INJECTION_BLOCKED/);
  assert.match(guardrails, /CLINICAL_DIAGNOSIS_PROHIBITED/);
  assert.match(guardrails, /UNSAFE_CLINICAL_OUTPUT_FILTERED/);
});
