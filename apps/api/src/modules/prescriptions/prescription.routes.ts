import { Router } from "express";
import { z } from "zod";
import { ConsentScope, EncounterStatus, PrescriptionStatus, UserRole } from "@medicore/shared-types";
import {
  createPrescriptionSchema,
  updatePrescriptionStatusSchema,
  uuidParamSchema
} from "@medicore/validation";
import type { ApiContext } from "../../types/context.js";
import { type AuthenticatedRequest, requireRole } from "../../middleware/auth.js";
import { assertPatientAccess } from "../../middleware/authorizePatient.js";
import { validateBody, validateParams } from "../../middleware/validate.js";
import { AppError } from "../../middleware/errorHandler.js";
import { sendSuccess } from "../../lib/response.js";
import { recordAuditEvent } from "../audit-logs/audit.service.js";

const encounterIdParam = z.object({ encounterId: z.string().uuid() });
const patientIdParam = z.object({ patientId: z.string().uuid() });

const RX_TRANSITIONS: Record<PrescriptionStatus, PrescriptionStatus[]> = {
  [PrescriptionStatus.DRAFT]: [PrescriptionStatus.ISSUED, PrescriptionStatus.CANCELLED],
  [PrescriptionStatus.ISSUED]: [PrescriptionStatus.DISPENSED, PrescriptionStatus.CANCELLED],
  [PrescriptionStatus.DISPENSED]: [],
  [PrescriptionStatus.CANCELLED]: []
};

export function createPrescriptionRouter(ctx: ApiContext): Router {
  const router = Router();

  router.post(
    "/encounters/:encounterId/prescriptions",
    ctx.authenticate,
    requireRole(UserRole.DOCTOR),
    validateParams(encounterIdParam),
    validateBody(createPrescriptionSchema),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const user = req.user!;
        const { encounterId } = req.params as { encounterId: string };
        const body = req.body as z.infer<typeof createPrescriptionSchema>;

        const encounter = await ctx.prisma.clinicalEncounter.findUnique({ where: { id: encounterId } });
        if (!encounter) throw new AppError(404, "ENCOUNTER_NOT_FOUND", "Encounter not found");
        if (encounter.doctorId !== user.staffProfileId) {
          throw new AppError(403, "FORBIDDEN", "Only the attending physician may issue prescriptions");
        }
        if (encounter.status !== EncounterStatus.OPEN) {
          throw new AppError(409, "ENCOUNTER_LOCKED", "Cannot issue prescription on a signed encounter");
        }

        const prescription = await ctx.prisma.prescription.create({
          data: {
            encounterId,
            prescribedById: user.staffProfileId!,
            medicationName: body.medicationName,
            dosage: body.dosage,
            frequency: body.frequency,
            durationDays: body.durationDays,
            instructions: body.instructions ?? null,
            status: PrescriptionStatus.ISSUED
          }
        });

        await recordAuditEvent(ctx.prisma, {
          actorId: user.userId,
          actorRole: user.role,
          action: "PRESCRIPTION_ISSUED",
          resourceType: "Prescription",
          resourceId: prescription.id,
          outcome: "SUCCESS",
          ipAddress: req.ip,
          correlationId: req.headers["x-correlation-id"] as string | undefined
        });

        sendSuccess(req, res, prescription, 201);
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    "/patient/:patientId",
    ctx.authenticate,
    validateParams(patientIdParam),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const { patientId } = req.params as { patientId: string };
        await assertPatientAccess({
          prisma: ctx.prisma,
          user: req.user!,
          patientId,
          consentScope: ConsentScope.CLINICAL_READ
        });

        const prescriptions = await ctx.prisma.prescription.findMany({
          where: { encounter: { patientId } },
          orderBy: { createdAt: "desc" }
        });
        sendSuccess(req, res, prescriptions);
      } catch (err) {
        next(err);
      }
    }
  );

  router.patch(
    "/:id/status",
    ctx.authenticate,
    requireRole(UserRole.DOCTOR, UserRole.NURSE),
    validateParams(uuidParamSchema),
    validateBody(updatePrescriptionStatusSchema),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const { id } = req.params as { id: string };
        const { status } = req.body as z.infer<typeof updatePrescriptionStatusSchema>;
        const existing = await ctx.prisma.prescription.findUnique({ where: { id } });
        if (!existing) throw new AppError(404, "PRESCRIPTION_NOT_FOUND", "Prescription not found");

        const allowed = RX_TRANSITIONS[existing.status as PrescriptionStatus] ?? [];
        if (!allowed.includes(status)) {
          throw new AppError(
            422,
            "INVALID_STATE_TRANSITION",
            `Cannot transition prescription from ${existing.status} to ${status}`
          );
        }

        const updated = await ctx.prisma.prescription.update({
          where: { id },
          data: { status }
        });
        sendSuccess(req, res, updated);
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}
