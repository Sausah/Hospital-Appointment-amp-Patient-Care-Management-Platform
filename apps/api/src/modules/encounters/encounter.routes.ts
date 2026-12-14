import { Router } from "express";
import { z } from "zod";
import { AppointmentStatus, ConsentScope, EncounterStatus, UserRole } from "@medicore/shared-types";
import {
  createEncounterSchema,
  triageVitalsSchema,
  uuidParamSchema
} from "@medicore/validation";
import type { ApiContext } from "../../types/context.js";
import { type AuthenticatedRequest, requireRole } from "../../middleware/auth.js";
import { assertPatientAccess } from "../../middleware/authorizePatient.js";
import { validateBody, validateParams } from "../../middleware/validate.js";
import { AppError } from "../../middleware/errorHandler.js";
import { sendSuccess } from "../../lib/response.js";
import { recordAuditEvent } from "../audit-logs/audit.service.js";

export function createEncounterRouter(ctx: ApiContext): Router {
  const router = Router();

  router.post(
    "/",
    ctx.authenticate,
    requireRole(UserRole.DOCTOR, UserRole.NURSE),
    validateBody(createEncounterSchema),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const user = req.user!;
        const body = req.body as z.infer<typeof createEncounterSchema>;
        const appointment = await ctx.prisma.appointment.findUnique({
          where: { id: body.appointmentId }
        });
        if (!appointment) {
          throw new AppError(404, "APPOINTMENT_NOT_FOUND", "Appointment not found");
        }
        if (
          appointment.status !== AppointmentStatus.CHECKED_IN &&
          appointment.status !== AppointmentStatus.IN_PROGRESS &&
          appointment.status !== AppointmentStatus.CONFIRMED
        ) {
          throw new AppError(422, "INVALID_APPOINTMENT_STATE", "Appointment cannot open an encounter");
        }

        await assertPatientAccess({
          prisma: ctx.prisma,
          user,
          patientId: appointment.patientId,
          consentScope: ConsentScope.CLINICAL_READ
        });

        const existingEncounter = await ctx.prisma.clinicalEncounter.findUnique({
          where: { appointmentId: body.appointmentId }
        });
        if (existingEncounter) {
          throw new AppError(409, "ENCOUNTER_ALREADY_EXISTS", "Encounter already exists for appointment");
        }

        const encounter = await ctx.prisma.$transaction(async (tx) => {
          const created = await tx.clinicalEncounter.create({
            data: {
              appointmentId: appointment.id,
              patientId: appointment.patientId,
              doctorId: appointment.doctorId,
              nurseId: user.role === UserRole.NURSE ? user.staffProfileId : null,
              chiefComplaint: body.chiefComplaint,
              clinicalNotes: body.clinicalNotes ?? null,
              status: EncounterStatus.OPEN
            }
          });
          await tx.appointment.update({
            where: { id: appointment.id },
            data: { status: AppointmentStatus.IN_PROGRESS }
          });
          await recordAuditEvent(tx, {
            actorId: user.userId,
            actorRole: user.role,
            action: "ENCOUNTER_CREATED",
            resourceType: "ClinicalEncounter",
            resourceId: created.id,
            outcome: "SUCCESS",
            ipAddress: req.ip,
            correlationId: req.headers["x-correlation-id"] as string | undefined
          });
          return created;
        });

        sendSuccess(req, res, encounter, 201);
      } catch (err) {
        next(err);
      }
    }
  );

  router.get("/:id", ctx.authenticate, validateParams(uuidParamSchema), async (req: AuthenticatedRequest, res, next) => {
    try {
      const { id } = req.params as { id: string };
      const encounter = await ctx.prisma.clinicalEncounter.findUnique({
        where: { id },
        include: { diagnoses: true, prescriptions: true, labOrders: true }
      });
      if (!encounter) {
        throw new AppError(404, "ENCOUNTER_NOT_FOUND", "Encounter not found");
      }

      await assertPatientAccess({
        prisma: ctx.prisma,
        user: req.user!,
        patientId: encounter.patientId,
        consentScope: ConsentScope.CLINICAL_READ
      });

      sendSuccess(req, res, encounter);
    } catch (err) {
      next(err);
    }
  });

  router.patch(
    "/:id/triage",
    ctx.authenticate,
    requireRole(UserRole.NURSE, UserRole.DOCTOR),
    validateParams(uuidParamSchema),
    validateBody(triageVitalsSchema),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const user = req.user!;
        const { id } = req.params as { id: string };
        const body = req.body as z.infer<typeof triageVitalsSchema>;

        const existing = await ctx.prisma.clinicalEncounter.findUnique({ where: { id } });
        if (!existing) {
          throw new AppError(404, "ENCOUNTER_NOT_FOUND", "Encounter not found");
        }
        if (existing.status !== EncounterStatus.OPEN) {
          throw new AppError(409, "ENCOUNTER_LOCKED", "Cannot modify triage on a signed/locked encounter");
        }

        await assertPatientAccess({
          prisma: ctx.prisma,
          user,
          patientId: existing.patientId,
          consentScope: ConsentScope.CLINICAL_READ
        });

        const updated = await ctx.prisma.clinicalEncounter.update({
          where: { id },
          data: {
            ...body,
            nurseId: user.role === UserRole.NURSE ? user.staffProfileId : existing.nurseId
          }
        });

        await recordAuditEvent(ctx.prisma, {
          actorId: user.userId,
          actorRole: user.role,
          action: "ENCOUNTER_TRIAGE_UPDATED",
          resourceType: "ClinicalEncounter",
          resourceId: id,
          outcome: "SUCCESS",
          ipAddress: req.ip,
          correlationId: req.headers["x-correlation-id"] as string | undefined
        });

        sendSuccess(req, res, updated);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    "/:id/sign",
    ctx.authenticate,
    requireRole(UserRole.DOCTOR),
    validateParams(uuidParamSchema),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const user = req.user!;
        const { id } = req.params as { id: string };

        const existing = await ctx.prisma.clinicalEncounter.findUnique({ where: { id } });
        if (!existing) {
          throw new AppError(404, "ENCOUNTER_NOT_FOUND", "Encounter not found");
        }
        if (existing.doctorId !== user.staffProfileId) {
          throw new AppError(403, "FORBIDDEN", "Only the attending physician may sign this encounter");
        }
        if (existing.status !== EncounterStatus.OPEN) {
          throw new AppError(409, "ALREADY_SIGNED", "Encounter is already signed or locked");
        }

        const signed = await ctx.prisma.$transaction(async (tx) => {
          const updated = await tx.clinicalEncounter.update({
            where: { id },
            data: { status: EncounterStatus.SIGNED, signedAt: new Date() }
          });
          await tx.appointment.update({
            where: { id: existing.appointmentId },
            data: { status: AppointmentStatus.COMPLETED }
          });
          await recordAuditEvent(tx, {
            actorId: user.userId,
            actorRole: user.role,
            action: "ENCOUNTER_SIGNED",
            resourceType: "ClinicalEncounter",
            resourceId: id,
            outcome: "SUCCESS",
            ipAddress: req.ip,
            correlationId: req.headers["x-correlation-id"] as string | undefined
          });
          return updated;
        });

        sendSuccess(req, res, signed);
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}
