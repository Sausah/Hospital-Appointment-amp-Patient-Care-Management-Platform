import crypto from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import { ConsentScope, UserRole } from "@medicore/shared-types";
import { uuidParamSchema } from "@medicore/validation";
import { env } from "../../config/env.js";
import type { ApiContext } from "../../types/context.js";
import { type AuthenticatedRequest, requireRole } from "../../middleware/auth.js";
import { assertPatientAccess } from "../../middleware/authorizePatient.js";
import { validateParams } from "../../middleware/validate.js";
import { AppError } from "../../middleware/errorHandler.js";
import { sendSuccess } from "../../lib/response.js";
import { recordAuditEvent } from "../audit-logs/audit.service.js";

const syncParamsSchema = z.object({
  resourceType: z.enum(["Patient", "Encounter"]),
  id: z.string().uuid()
});

export interface FhirTransport {
  send(resourceType: string, payload: Record<string, unknown>): Promise<{ fhirId: string }>;
}

export function createDefaultFhirTransport(): FhirTransport {
  const mockStore = new Map<string, Record<string, unknown>>();
  return {
    async send(resourceType, payload) {
      if (env.FHIR_MODE === "local_mock") {
        const fhirId = `fhir-mock-${crypto.randomBytes(4).toString("hex")}`;
        mockStore.set(`${resourceType}/${fhirId}`, { ...payload, id: fhirId });
        return { fhirId };
      }

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 5000);
      try {
        const res = await fetch(`${env.FHIR_BASE_URL}/${resourceType}`, {
          method: "POST",
          headers: { "Content-Type": "application/fhir+json" },
          body: JSON.stringify(payload),
          signal: controller.signal
        });
        if (!res.ok) {
          throw new Error(`FHIR server returned HTTP ${res.status}`);
        }
        const json = (await res.json()) as { id?: string };
        return { fhirId: json.id ?? `fhir-ext-${crypto.randomUUID()}` };
      } finally {
        clearTimeout(timeout);
      }
    }
  };
}

export function createFhirRouter(
  ctx: ApiContext,
  transport: FhirTransport = createDefaultFhirTransport()
): Router {
  const router = Router();
  const mockServerResources = new Map<string, Record<string, unknown>>();

  router.post("/mock-server/:resourceType", (req, res) => {
    const resourceType = req.params.resourceType;
    const fhirId = `fhir-mock-${crypto.randomBytes(4).toString("hex")}`;
    const stored = { ...(req.body as Record<string, unknown>), id: fhirId, resourceType };
    mockServerResources.set(`${resourceType}/${fhirId}`, stored);
    res.status(201).json(stored);
  });

  router.get("/mock-server/:resourceType/:fhirId", (req, res) => {
    const item = mockServerResources.get(`${req.params.resourceType}/${req.params.fhirId}`);
    if (!item) {
      res.status(404).json({ resourceType: "OperationOutcome", issue: [{ severity: "error", code: "not-found" }] });
      return;
    }
    res.json(item);
  });

  router.get("/Patient/:id", ctx.authenticate, validateParams(uuidParamSchema), async (req: AuthenticatedRequest, res, next) => {
    try {
      const { id } = req.params as { id: string };
      await assertPatientAccess({
        prisma: ctx.prisma,
        user: req.user!,
        patientId: id,
        consentScope: ConsentScope.FHIR_EXPORT,
        allowAdminRead: false
      });

      const patient = await ctx.prisma.patient.findUnique({ where: { id } });
      if (!patient) throw new AppError(404, "PATIENT_NOT_FOUND", "Patient not found");

      const fhirPatient = {
        resourceType: "Patient",
        id: patient.id,
        identifier: [{ system: "urn:medicore:mrn", value: patient.mrn }],
        active: true,
        name: [{ use: "official", family: patient.lastName, given: [patient.firstName] }],
        gender: patient.gender.toLowerCase(),
        birthDate: patient.dateOfBirth.toISOString().slice(0, 10),
        meta: { tag: [{ system: "urn:medicore:mode", code: env.FHIR_MODE }] }
      };

      sendSuccess(req, res, fhirPatient);
    } catch (err) {
      next(err);
    }
  });

  router.get("/Encounter/:id", ctx.authenticate, validateParams(uuidParamSchema), async (req: AuthenticatedRequest, res, next) => {
    try {
      const { id } = req.params as { id: string };
      const encounter = await ctx.prisma.clinicalEncounter.findUnique({
        where: { id },
        include: { diagnoses: true }
      });
      if (!encounter) throw new AppError(404, "ENCOUNTER_NOT_FOUND", "Encounter not found");

      await assertPatientAccess({
        prisma: ctx.prisma,
        user: req.user!,
        patientId: encounter.patientId,
        consentScope: ConsentScope.FHIR_EXPORT
      });

      const fhirEncounter = {
        resourceType: "Encounter",
        id: encounter.id,
        status: encounter.status === "OPEN" ? "in-progress" : "finished",
        subject: { reference: `Patient/${encounter.patientId}` },
        reasonCode: [{ text: encounter.chiefComplaint }],
        diagnosis: encounter.diagnoses.map((d) => ({
          condition: { display: `${d.icd10Code} - ${d.description}` }
        })),
        meta: { tag: [{ system: "urn:medicore:mode", code: env.FHIR_MODE }] }
      };

      sendSuccess(req, res, fhirEncounter);
    } catch (err) {
      next(err);
    }
  });

  router.post(
    "/sync/:resourceType/:id",
    ctx.authenticate,
    requireRole(UserRole.DOCTOR, UserRole.HOSPITAL_ADMIN),
    validateParams(syncParamsSchema),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const { resourceType, id } = req.params as z.infer<typeof syncParamsSchema>;
        let patientId: string;
        let payload: Record<string, unknown>;

        if (resourceType === "Patient") {
          const patient = await ctx.prisma.patient.findUnique({ where: { id } });
          if (!patient) throw new AppError(404, "PATIENT_NOT_FOUND", "Patient not found");
          patientId = patient.id;
          payload = {
            resourceType: "Patient",
            identifier: [{ system: "urn:medicore:mrn", value: patient.mrn }],
            name: [{ family: patient.lastName, given: [patient.firstName] }]
          };
        } else {
          const encounter = await ctx.prisma.clinicalEncounter.findUnique({ where: { id } });
          if (!encounter) throw new AppError(404, "ENCOUNTER_NOT_FOUND", "Encounter not found");
          patientId = encounter.patientId;
          payload = {
            resourceType: "Encounter",
            status: encounter.status === "OPEN" ? "in-progress" : "finished",
            subject: { reference: `Patient/${encounter.patientId}` }
          };
        }

        await assertPatientAccess({
          prisma: ctx.prisma,
          user: req.user!,
          patientId,
          consentScope: ConsentScope.FHIR_EXPORT
        });

        let synced: { fhirId: string };
        try {
          synced = await transport.send(resourceType, payload);
        } catch (err) {
          throw new AppError(
            502,
            "FHIR_SYNC_FAILED",
            `FHIR synchronization failed (${env.FHIR_MODE}): ${(err as Error).message}`
          );
        }

        const mapping = await ctx.prisma.fhirMapping.upsert({
          where: { localResource_localId: { localResource: resourceType, localId: id } },
          update: {
            fhirId: synced.fhirId,
            lastSyncStatus: `SYNCED_${env.FHIR_MODE.toUpperCase()}`,
            lastSyncedAt: new Date()
          },
          create: {
            patientId,
            localResource: resourceType,
            localId: id,
            fhirResource: resourceType,
            fhirId: synced.fhirId,
            lastSyncStatus: `SYNCED_${env.FHIR_MODE.toUpperCase()}`
          }
        });

        await recordAuditEvent(ctx.prisma, {
          actorId: req.user!.userId,
          actorRole: req.user!.role,
          action: "FHIR_RESOURCE_SYNCED",
          resourceType,
          resourceId: id,
          outcome: "SUCCESS",
          ipAddress: req.ip,
          correlationId: req.headers["x-correlation-id"] as string | undefined,
          metadata: { fhirId: synced.fhirId, mode: env.FHIR_MODE }
        });

        sendSuccess(req, res, { mapping, mode: env.FHIR_MODE, liveExternal: false });
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}
