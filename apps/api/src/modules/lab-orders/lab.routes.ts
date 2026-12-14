import { Router } from "express";
import { z } from "zod";
import { ConsentScope, LabOrderStatus, UserRole } from "@medicore/shared-types";
import {
  createLabOrderSchema,
  paginationQuerySchema,
  submitLabResultSchema,
  updateLabOrderStatusSchema,
  uuidParamSchema
} from "@medicore/validation";
import type { ApiContext } from "../../types/context.js";
import { type AuthenticatedRequest, requireRole } from "../../middleware/auth.js";
import { assertPatientAccess } from "../../middleware/authorizePatient.js";
import { validateBody, validateParams, validateQuery } from "../../middleware/validate.js";
import { AppError } from "../../middleware/errorHandler.js";
import { sendPaginated, sendSuccess } from "../../lib/response.js";
import { recordAuditEvent } from "../audit-logs/audit.service.js";

const LAB_TRANSITIONS: Record<LabOrderStatus, LabOrderStatus[]> = {
  [LabOrderStatus.ORDERED]: [LabOrderStatus.COLLECTED, LabOrderStatus.CANCELLED],
  [LabOrderStatus.COLLECTED]: [LabOrderStatus.IN_PROGRESS, LabOrderStatus.CANCELLED],
  [LabOrderStatus.IN_PROGRESS]: [LabOrderStatus.RESULTED, LabOrderStatus.CANCELLED],
  [LabOrderStatus.RESULTED]: [LabOrderStatus.VERIFIED],
  [LabOrderStatus.VERIFIED]: [],
  [LabOrderStatus.CANCELLED]: []
};

export function createLabRouter(ctx: ApiContext): Router {
  const router = Router();

  router.post(
    "/",
    ctx.authenticate,
    requireRole(UserRole.DOCTOR),
    validateBody(createLabOrderSchema),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const user = req.user!;
        const body = req.body as z.infer<typeof createLabOrderSchema>;
        const encounter = await ctx.prisma.clinicalEncounter.findUnique({
          where: { id: body.encounterId }
        });
        if (!encounter) throw new AppError(404, "ENCOUNTER_NOT_FOUND", "Encounter not found");
        if (encounter.doctorId !== user.staffProfileId) {
          throw new AppError(403, "FORBIDDEN", "Only the attending doctor may order labs");
        }

        const labOrder = await ctx.prisma.labOrder.create({
          data: {
            encounterId: body.encounterId,
            patientId: encounter.patientId,
            orderedById: user.staffProfileId!,
            testCode: body.testCode,
            testName: body.testName,
            priority: body.priority,
            clinicalIndication: body.clinicalIndication ?? null,
            status: LabOrderStatus.ORDERED
          }
        });

        await recordAuditEvent(ctx.prisma, {
          actorId: user.userId,
          actorRole: user.role,
          action: "LAB_ORDER_CREATED",
          resourceType: "LabOrder",
          resourceId: labOrder.id,
          outcome: "SUCCESS",
          ipAddress: req.ip,
          correlationId: req.headers["x-correlation-id"] as string | undefined
        });

        sendSuccess(req, res, labOrder, 201);
      } catch (err) {
        next(err);
      }
    }
  );

  router.get("/", ctx.authenticate, validateQuery(paginationQuerySchema), async (req: AuthenticatedRequest, res, next) => {
    try {
      const user = req.user!;
      const { page, limit } = req.query as unknown as z.infer<typeof paginationQuerySchema>;
      let where: Record<string, unknown> = {};
      if (user.role === UserRole.PATIENT) {
        where = { patientId: user.patientProfileId ?? "__none__" };
      } else if (user.role === UserRole.DOCTOR) {
        where = { orderedById: user.staffProfileId ?? "__none__" };
      }

      const [rows, total] = await Promise.all([
        ctx.prisma.labOrder.findMany({
          where,
          include: {
            results: true,
            patient: { select: { id: true, mrn: true, firstName: true, lastName: true } }
          },
          orderBy: { createdAt: "desc" },
          skip: (page - 1) * limit,
          take: limit
        }),
        ctx.prisma.labOrder.count({ where })
      ]);

      const sanitized = rows.map((order) => ({
        ...order,
        results:
          user.role === UserRole.PATIENT && order.status !== LabOrderStatus.VERIFIED
            ? []
            : order.results
      }));

      sendPaginated(req, res, sanitized, { page, limit, total });
    } catch (err) {
      next(err);
    }
  });

  router.get("/:id", ctx.authenticate, validateParams(uuidParamSchema), async (req: AuthenticatedRequest, res, next) => {
    try {
      const user = req.user!;
      const { id } = req.params as { id: string };
      const order = await ctx.prisma.labOrder.findUnique({
        where: { id },
        include: { results: true }
      });
      if (!order) throw new AppError(404, "LAB_ORDER_NOT_FOUND", "Lab order not found");

      await assertPatientAccess({
        prisma: ctx.prisma,
        user,
        patientId: order.patientId,
        consentScope: ConsentScope.LAB_READ
      });

      const responseOrder =
        user.role === UserRole.PATIENT && order.status !== LabOrderStatus.VERIFIED
          ? { ...order, results: [] }
          : order;

      sendSuccess(req, res, responseOrder);
    } catch (err) {
      next(err);
    }
  });

  router.patch(
    "/:id/status",
    ctx.authenticate,
    requireRole(UserRole.LAB_TECHNICIAN, UserRole.DOCTOR),
    validateParams(uuidParamSchema),
    validateBody(updateLabOrderStatusSchema),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const user = req.user!;
        const { id } = req.params as { id: string };
        const { status } = req.body as z.infer<typeof updateLabOrderStatusSchema>;
        const existing = await ctx.prisma.labOrder.findUnique({ where: { id } });
        if (!existing) throw new AppError(404, "LAB_ORDER_NOT_FOUND", "Lab order not found");

        if (status === LabOrderStatus.VERIFIED) {
          throw new AppError(400, "USE_VERIFY_ENDPOINT", "Use POST /:id/verify to verify lab results");
        }
        if (user.role === UserRole.DOCTOR && status !== LabOrderStatus.CANCELLED) {
          throw new AppError(403, "FORBIDDEN", "Doctors may only cancel lab orders");
        }

        const allowed = LAB_TRANSITIONS[existing.status as LabOrderStatus] ?? [];
        if (!allowed.includes(status)) {
          throw new AppError(
            422,
            "INVALID_STATE_TRANSITION",
            `Cannot transition lab order from ${existing.status} to ${status}`
          );
        }

        const updated = await ctx.prisma.labOrder.update({
          where: { id },
          data: {
            status,
            assignedTechId:
              user.role === UserRole.LAB_TECHNICIAN ? user.staffProfileId : existing.assignedTechId,
            collectedAt: status === LabOrderStatus.COLLECTED ? new Date() : existing.collectedAt
          }
        });

        sendSuccess(req, res, updated);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    "/:id/results",
    ctx.authenticate,
    requireRole(UserRole.LAB_TECHNICIAN),
    validateParams(uuidParamSchema),
    validateBody(submitLabResultSchema),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const user = req.user!;
        const { id } = req.params as { id: string };
        const body = req.body as z.infer<typeof submitLabResultSchema>;
        const existing = await ctx.prisma.labOrder.findUnique({ where: { id } });
        if (!existing) throw new AppError(404, "LAB_ORDER_NOT_FOUND", "Lab order not found");

        if (
          existing.status !== LabOrderStatus.COLLECTED &&
          existing.status !== LabOrderStatus.IN_PROGRESS
        ) {
          throw new AppError(
            422,
            "INVALID_LAB_STATE",
            `Cannot submit results when lab order is ${existing.status}`
          );
        }

        const result = await ctx.prisma.$transaction(async (tx) => {
          const created = await tx.labResult.create({
            data: {
              labOrderId: id,
              value: body.value,
              unit: body.unit ?? null,
              referenceRange: body.referenceRange ?? null,
              abnormalFlag: body.abnormalFlag,
              technicianNotes: body.technicianNotes ?? null
            }
          });
          await tx.labOrder.update({
            where: { id },
            data: {
              status: LabOrderStatus.RESULTED,
              assignedTechId: user.staffProfileId ?? existing.assignedTechId
            }
          });
          return created;
        });

        sendSuccess(req, res, result, 201);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    "/:id/verify",
    ctx.authenticate,
    requireRole(UserRole.LAB_TECHNICIAN),
    validateParams(uuidParamSchema),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const user = req.user!;
        const { id } = req.params as { id: string };
        const existing = await ctx.prisma.labOrder.findUnique({
          where: { id },
          include: { results: true, patient: true }
        });
        if (!existing) throw new AppError(404, "LAB_ORDER_NOT_FOUND", "Lab order not found");
        if (existing.status !== LabOrderStatus.RESULTED || existing.results.length === 0) {
          throw new AppError(
            422,
            "RESULT_REQUIRED_BEFORE_VERIFY",
            "Lab order must have submitted results before verification"
          );
        }

        const verified = await ctx.prisma.$transaction(async (tx) => {
          await tx.labResult.updateMany({
            where: { labOrderId: id },
            data: { verifiedById: user.staffProfileId, verifiedAt: new Date() }
          });
          const updated = await tx.labOrder.update({
            where: { id },
            data: { status: LabOrderStatus.VERIFIED, verifiedAt: new Date() },
            include: { results: true }
          });
          await recordAuditEvent(tx, {
            actorId: user.userId,
            actorRole: user.role,
            action: "LAB_RESULT_VERIFIED",
            resourceType: "LabOrder",
            resourceId: id,
            outcome: "SUCCESS",
            ipAddress: req.ip,
            correlationId: req.headers["x-correlation-id"] as string | undefined
          });
          return updated;
        });

        if (existing.patient.userId) {
          await ctx.notifications.enqueue({
            userId: existing.patient.userId,
            channel: "IN_APP",
            subject: "Verified Laboratory Result Available",
            body: `Your lab order (${existing.testName}) has been verified.`,
            metadata: { labOrderId: id }
          });
        }

        sendSuccess(req, res, verified);
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}
