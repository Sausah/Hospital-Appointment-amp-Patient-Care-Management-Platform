import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const ROOT = path.resolve(import.meta.dirname, "../..");

test("OpenAPI spec and Postman collection exist and cover all core domains", () => {
  const openApiPath = path.join(ROOT, "docs/api/openapi.json");
  const postmanPath = path.join(ROOT, "docs/api/medicore.postman_collection.json");
  assert.equal(fs.existsSync(openApiPath), true);
  assert.equal(fs.existsSync(postmanPath), true);

  const openApi = JSON.parse(fs.readFileSync(openApiPath, "utf8"));
  for (const requiredPath of [
    "/auth/login",
    "/patients",
    "/appointments",
    "/encounters",
    "/lab-orders",
    "/billing/invoices",
    "/consents",
    "/audit-logs",
    "/fhir/Patient/{id}",
    "/notifications",
    "/incidents"
  ]) {
    assert.ok(openApi.paths[requiredPath], `Missing OpenAPI path: ${requiredPath}`);
  }
});

test("Docker Compose defines postgres (pgvector), redis, api, analytics, and web services", () => {
  const compose = fs.readFileSync(
    path.join(ROOT, "infrastructure/docker/docker-compose.yml"),
    "utf8"
  );
  for (const svc of ["postgres:", "redis:", "api:", "analytics:", "web:", "pgvector/pgvector:pg16"]) {
    assert.ok(compose.includes(svc), `Missing service/image in compose: ${svc}`);
  }
});
