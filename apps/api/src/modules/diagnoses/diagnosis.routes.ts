import { Router } from "express";
import { z } from "zod";
import { ConsentScope, EncounterStatus, UserRole } from "@medicore/shared-types";
import { createDiagnosisSchema } from "@medicore/validation";
import type { ApiContext } from "../../types/context.js";
import { type AuthenticatedRequest, requireRole } from "../../middleware/auth.js";
import { assertPatientAccess } from "../../middleware/authorizePatient.js";
import { validateBody, validateParams } from "../../middleware/validate.js";
import { AppError } from "../../middleware/errorHandler.js";
import { sendSuccess } from "../../lib/response.js";
import { recordAuditEvent } from "../audit-logs/audit.service.js";

const encounterIdParam = z.object({ encounterId: z.string().uuid() });

export function createDiagnosisRouter(ctx: ApiContext): Router {
  const router = Router();

  router.post(
    "/encounters/:encounterId/diagnoses",
    ctx.authenticate,
    requireRole(UserRole.DOCTOR),
    validateParams(encounterIdParam),
    validateBody(createDiagnosisSchema),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const user = req.user!;
        const { encounterId } = req.params as { encounterId: string };
        const body = req.body as z.infer<typeof createDiagnosisSchema>;

        const encounter = await ctx.prisma.clinicalEncounter.findUnique({ where: { id: encounterId } });
        if (!encounter) throw new AppError(404, "ENCOUNTER_NOT_FOUND", "Encounter not found");
        if (encounter.doctorId !== user.staffProfileId) {
          throw new AppError(403, "FORBIDDEN", "Only the attending physician may record diagnoses");
        }
        if (encounter.status !== EncounterStatus.OPEN) {
          throw new AppError(409, "ENCOUNTER_LOCKED", "Cannot add diagnoses to a signed encounter");
        }

        const diagnosis = await ctx.prisma.diagnosis.create({
          data: {
            encounterId,
            recordedById: user.staffProfileId!,
            icd10Code: body.icd10Code,
            description: body.description,
            isPrimary: body.isPrimary
          }
        });

        await recordAuditEvent(ctx.prisma, {
          actorId: user.userId,
          actorRole: user.role,
          action: "DIAGNOSIS_RECORDED",
          resourceType: "Diagnosis",
          resourceId: diagnosis.id,
          outcome: "SUCCESS",
          ipAddress: req.ip,
          correlationId: req.headers["x-correlation-id"] as string | undefined,
          metadata: { encounterId, icd10Code: body.icd10Code }
        });

        sendSuccess(req, res, diagnosis, 201);
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    "/encounters/:encounterId/diagnoses",
    ctx.authenticate,
    validateParams(encounterIdParam),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const { encounterId } = req.params as { encounterId: string };
        const encounter = await ctx.prisma.clinicalEncounter.findUnique({ where: { id: encounterId } });
        if (!encounter) throw new AppError(404, "ENCOUNTER_NOT_FOUND", "Encounter not found");

        await assertPatientAccess({
          prisma: ctx.prisma,
          user: req.user!,
          patientId: encounter.patientId,
          consentScope: ConsentScope.CLINICAL_READ
        });

        const diagnoses = await ctx.prisma.diagnosis.findMany({
          where: { encounterId },
          orderBy: { createdAt: "asc" }
        });
        sendSuccess(req, res, diagnoses);
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}
