import { Router } from "express";
import { ConsentStatus, UserRole } from "@medicore/shared-types";
import { createConsentSchema, uuidParamSchema } from "@medicore/validation";
import type { ApiContext } from "../../types/context.js";
import { type AuthenticatedRequest, requireRole } from "../../middleware/auth.js";
import { validateBody, validateParams } from "../../middleware/validate.js";
import { AppError } from "../../middleware/errorHandler.js";
import { sendSuccess } from "../../lib/response.js";
import { recordAuditEvent } from "../audit-logs/audit.service.js";
import { z } from "zod";

const patientIdParam = z.object({ patientId: z.string().uuid() });

export function createConsentRouter(ctx: ApiContext): Router {
  const router = Router();

  router.post(
    "/",
    ctx.authenticate,
    requireRole(UserRole.PATIENT, UserRole.RECEPTIONIST, UserRole.HOSPITAL_ADMIN),
    validateBody(createConsentSchema),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const user = req.user!;
        const body = req.body as z.infer<typeof createConsentSchema>;
        const targetPatientId =
          user.role === UserRole.PATIENT ? user.patientProfileId : body.patientId;

        if (!targetPatientId) {
          throw new AppError(400, "MISSING_PATIENT_ID", "patientId is required");
        }
        if (user.role === UserRole.PATIENT && body.patientId && body.patientId !== user.patientProfileId) {
          throw new AppError(403, "IDOR_FORBIDDEN", "Patients may only manage their own consents");
        }

        const patient = await ctx.prisma.patient.findUnique({ where: { id: targetPatientId } });
        if (!patient) {
          throw new AppError(404, "PATIENT_NOT_FOUND", "Patient not found");
        }

        const consent = await ctx.prisma.consent.create({
          data: {
            patientId: targetPatientId,
            granteeRole: body.granteeRole ?? null,
            granteeUserId: body.granteeUserId ?? null,
            scope: body.scope,
            status: ConsentStatus.GRANTED,
            purpose: body.purpose,
            expiresAt: body.expiresAt ?? null
          }
        });

        await recordAuditEvent(ctx.prisma, {
          actorId: user.userId,
          actorRole: user.role,
          action: "CONSENT_GRANTED",
          resourceType: "Consent",
          resourceId: consent.id,
          outcome: "SUCCESS",
          ipAddress: req.ip,
          correlationId: req.headers["x-correlation-id"] as string | undefined,
          metadata: { patientId: targetPatientId, scope: body.scope }
        });

        sendSuccess(req, res, consent, 201);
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
        const user = req.user!;
        const { patientId } = req.params as { patientId: string };
        if (user.role === UserRole.PATIENT && user.patientProfileId !== patientId) {
          throw new AppError(403, "IDOR_FORBIDDEN", "Patients may only view their own consents");
        }
        const consents = await ctx.prisma.consent.findMany({
          where: { patientId },
          orderBy: { grantedAt: "desc" }
        });
        sendSuccess(req, res, consents);
      } catch (err) {
        next(err);
      }
    }
  );

  router.patch(
    "/:id/revoke",
    ctx.authenticate,
    requireRole(UserRole.PATIENT, UserRole.HOSPITAL_ADMIN),
    validateParams(uuidParamSchema),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const user = req.user!;
        const { id } = req.params as { id: string };
        const existing = await ctx.prisma.consent.findUnique({ where: { id } });
        if (!existing) {
          throw new AppError(404, "CONSENT_NOT_FOUND", "Consent record not found");
        }
        if (user.role === UserRole.PATIENT && existing.patientId !== user.patientProfileId) {
          throw new AppError(403, "IDOR_FORBIDDEN", "Patients may only revoke their own consents");
        }
        if (existing.status === ConsentStatus.REVOKED) {
          throw new AppError(409, "ALREADY_REVOKED", "Consent is already revoked");
        }

        const updated = await ctx.prisma.consent.update({
          where: { id },
          data: { status: ConsentStatus.REVOKED, revokedAt: new Date() }
        });

        await recordAuditEvent(ctx.prisma, {
          actorId: user.userId,
          actorRole: user.role,
          action: "CONSENT_REVOKED",
          resourceType: "Consent",
          resourceId: updated.id,
          outcome: "SUCCESS",
          ipAddress: req.ip,
          correlationId: req.headers["x-correlation-id"] as string | undefined,
          metadata: { patientId: existing.patientId, scope: existing.scope }
        });

        sendSuccess(req, res, updated);
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}
