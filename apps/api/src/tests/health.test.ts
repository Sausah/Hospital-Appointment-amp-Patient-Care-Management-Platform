import { describe, expect, it } from "vitest";
import { Prisma } from "@prisma/client";
import request from "supertest";
import { createApp } from "../app.js";
import { loadEnv } from "../config/env.js";
import { InMemoryRevocationStore } from "../lib/redis.js";
import { createMockPrisma } from "./helpers/mockPrisma.js";

describe("MediCore API Core & Health", () => {
  it("returns 200 ok when database health check passes", async () => {
    const app = createApp({ checkDatabase: async () => true });
    const res = await request(app).get("/health");
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.database).toBe("up");
    expect(res.headers["x-correlation-id"]).toBeTruthy();
  });

  it("returns 503 degraded when database health check fails (failure-path)", async () => {
    const app = createApp({
      checkDatabase: async () => {
        throw new Error("DB unreachable");
      }
    });
    const res = await request(app).get("/health");
    expect(res.status).toBe(503);
    expect(res.body.success).toBe(false);
    expect(res.body.data.database).toBe("down");
  });

  it("returns 404 JSON envelope for unknown routes", async () => {
    const app = createApp();
    const res = await request(app).get("/api/v1/does-not-exist");
    expect(res.status).toBe(404);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe("NOT_FOUND");
  });

  it("rejects invalid short JWT_ACCESS_SECRET (invalid-input)", () => {
    expect(() => loadEnv({ JWT_ACCESS_SECRET: "too-short" })).toThrow();
  });

  it("maps PrismaClientInitializationError to 503 DATABASE_UNAVAILABLE (failure-path)", async () => {
    const mockPrisma = createMockPrisma();
    (mockPrisma.user as unknown as { findUnique: () => Promise<never> }).findUnique = async () => {
      throw new Prisma.PrismaClientInitializationError("Can't reach database server", "6.19.3");
    };
    const app = createApp({ prisma: mockPrisma, revocationStore: new InMemoryRevocationStore() });
    const res = await request(app).post("/api/v1/auth/register").send({
      email: "dbdown@medicore.synthetic",
      password: "StrongPassword#2026!",
      firstName: "Alex",
      lastName: "Synthetic",
      dateOfBirth: "1990-01-01",
      gender: "NON_BINARY",
      phone: "+1-555-0199",
      address: "100 Synthetic Way",
      emergencyContactName: "Jordan",
      emergencyContactPhone: "+1-555-0198"
    });
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe("DATABASE_UNAVAILABLE");
  });
});
