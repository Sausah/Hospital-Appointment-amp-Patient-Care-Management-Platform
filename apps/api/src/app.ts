import crypto from "node:crypto";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import rateLimit from "express-rate-limit";
import type { PrismaClient } from "@prisma/client";
import { env } from "./config/env.js";
import { prisma as defaultPrisma } from "./lib/prisma.js";
import { createRevocationStore, type TokenRevocationStore } from "./lib/redis.js";
import { createAuthenticateMiddleware } from "./middleware/auth.js";
import { errorHandler } from "./middleware/errorHandler.js";
import { createNotificationDispatcher } from "./jobs/notification.queue.js";
import type { ApiContext, NotificationDispatcher } from "./types/context.js";
import { createAuthRouter } from "./modules/auth/auth.routes.js";
import { createAuditRouter } from "./modules/audit-logs/audit.routes.js";
import { createConsentRouter } from "./modules/consents/consent.routes.js";
import { createIncidentRouter } from "./modules/incidents/incident.routes.js";
import { createDepartmentRouter } from "./modules/departments/department.routes.js";
import { createStaffRouter } from "./modules/staff/staff.routes.js";
import { createPatientRouter } from "./modules/patients/patient.routes.js";
import { createScheduleRouter } from "./modules/schedules/schedule.routes.js";
import { createAppointmentRouter } from "./modules/appointments/appointment.routes.js";
import { createEncounterRouter } from "./modules/encounters/encounter.routes.js";
import { createDiagnosisRouter } from "./modules/diagnoses/diagnosis.routes.js";
import { createPrescriptionRouter } from "./modules/prescriptions/prescription.routes.js";
import { createLabRouter } from "./modules/lab-orders/lab.routes.js";
import { createBillingRouter } from "./modules/billing/billing.routes.js";
import { createFhirRouter, type FhirTransport } from "./modules/fhir/fhir.routes.js";
import { createNotificationRouter } from "./modules/notifications/notification.routes.js";
import { createAiGatewayRouter, type AiServiceTransport } from "./modules/ai-gateway/ai.routes.js";
import { openApiSpec } from "./openapi/spec.js";

export interface AppDependencies {
  prisma?: PrismaClient;
  revocationStore?: TokenRevocationStore;
  notifications?: NotificationDispatcher;
  fhirTransport?: FhirTransport;
  aiServiceTransport?: AiServiceTransport;
  checkDatabase?: () => Promise<boolean>;
}

export function createApp(deps: AppDependencies = {}) {
  const app = express();
  const prisma = deps.prisma ?? defaultPrisma;
  const revocationStore = deps.revocationStore ?? createRevocationStore();
  const notifications = deps.notifications ?? createNotificationDispatcher(prisma);
  const authenticate = createAuthenticateMiddleware(revocationStore);

  const ctx: ApiContext = {
    prisma,
    revocationStore,
    authenticate,
    notifications
  };

  app.disable("x-powered-by");
  app.use(helmet());
  app.use(
    cors({
      origin: env.CORS_ORIGIN.split(",").map((o) => o.trim()),
      credentials: true
    })
  );
  app.use(express.json({ limit: "1mb" }));
  app.use(cookieParser());

  app.use((req, res, next) => {
    const correlationId = (req.headers["x-correlation-id"] as string | undefined) ?? crypto.randomUUID();
    req.headers["x-correlation-id"] = correlationId;
    res.setHeader("x-correlation-id", correlationId);
    next();
  });

  app.use(
    rateLimit({
      windowMs: 60 * 1000,
      max: env.NODE_ENV === "test" ? 1000 : 120,
      standardHeaders: true,
      legacyHeaders: false
    })
  );

  app.get("/health", async (_req, res) => {
    let database = "not_checked";
    if (deps.checkDatabase) {
      try {
        const ok = await deps.checkDatabase();
        database = ok ? "up" : "down";
      } catch {
        database = "down";
      }
    }

    const status = database === "down" ? 503 : 200;
    res.status(status).json({
      success: status === 200,
      data: {
        service: "medicore-api",
        status: status === 200 ? "ok" : "degraded",
        database,
        fhirMode: env.FHIR_MODE,
        notificationTransport: env.NOTIFICATION_TRANSPORT
      }
    });
  });

  app.get("/api/v1/docs/openapi.json", (_req, res) => {
    res.json(openApiSpec);
  });

  app.use("/api/v1/auth", createAuthRouter(ctx));
  app.use("/api/v1/audit-logs", createAuditRouter(ctx));
  app.use("/api/v1/consents", createConsentRouter(ctx));
  app.use("/api/v1/incidents", createIncidentRouter(ctx));
  app.use("/api/v1/departments", createDepartmentRouter(ctx));
  app.use("/api/v1/staff", createStaffRouter(ctx));
  app.use("/api/v1/patients", createPatientRouter(ctx));
  app.use("/api/v1/schedules", createScheduleRouter(ctx));
  app.use("/api/v1/appointments", createAppointmentRouter(ctx));
  app.use("/api/v1/encounters", createEncounterRouter(ctx));
  app.use("/api/v1/diagnoses", createDiagnosisRouter(ctx));
  app.use("/api/v1/prescriptions", createPrescriptionRouter(ctx));
  app.use("/api/v1/lab-orders", createLabRouter(ctx));
  app.use("/api/v1/billing", createBillingRouter(ctx));
  app.use("/api/v1/fhir", createFhirRouter(ctx, deps.fhirTransport));
  app.use("/api/v1/notifications", createNotificationRouter(ctx));
  app.use("/api/v1/ai", createAiGatewayRouter(ctx, deps.aiServiceTransport));

  app.use((_req, res) => {
    res.status(404).json({
      success: false,
      error: {
        code: "NOT_FOUND",
        message: "Endpoint not found"
      }
    });
  });

  app.use(errorHandler);
  return app;
}
