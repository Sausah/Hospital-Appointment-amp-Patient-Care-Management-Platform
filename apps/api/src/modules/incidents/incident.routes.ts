import { Router } from "express";
import { z } from "zod";
import { IncidentStatus, UserRole } from "@medicore/shared-types";
import {
  createIncidentSchema,
  paginationQuerySchema,
  updateIncidentStatusSchema,
  uuidParamSchema
} from "@medicore/validation";
import type { ApiContext } from "../../types/context.js";
import { type AuthenticatedRequest, requireRole } from "../../middleware/auth.js";
import { validateBody, validateParams, validateQuery } from "../../middleware/validate.js";
import { AppError } from "../../middleware/errorHandler.js";
import { sendPaginated, sendSuccess } from "../../lib/response.js";
import { recordAuditEvent } from "../audit-logs/audit.service.js";

const INCIDENT_TRANSITIONS: Record<IncidentStatus, IncidentStatus[]> = {
  [IncidentStatus.OPEN]: [IncidentStatus.TRIAGED, IncidentStatus.INVESTIGATING, IncidentStatus.CLOSED],
  [IncidentStatus.TRIAGED]: [IncidentStatus.INVESTIGATING, IncidentStatus.CONTAINED, IncidentStatus.RESOLVED],
  [IncidentStatus.INVESTIGATING]: [IncidentStatus.CONTAINED, IncidentStatus.RESOLVED],
  [IncidentStatus.CONTAINED]: [IncidentStatus.RESOLVED],
  [IncidentStatus.RESOLVED]: [IncidentStatus.CLOSED, IncidentStatus.INVESTIGATING],
  [IncidentStatus.CLOSED]: []
};

const assignIncidentSchema = z.object({
  assignedToId: z.string().uuid()
});

export function createIncidentRouter(ctx: ApiContext): Router {
  const router = Router();

  router.post(
    "/",
    ctx.authenticate,
    validateBody(createIncidentSchema),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const user = req.user!;
        const body = req.body as z.infer<typeof createIncidentSchema>;
        const incident = await ctx.prisma.incident.create({
          data: {
            reportedById: user.userId,
            category: body.category,
            severity: body.severity,
            status: IncidentStatus.OPEN,
            title: body.title,
            description: body.description
          }
        });

        await recordAuditEvent(ctx.prisma, {
          actorId: user.userId,
          actorRole: user.role,
          action: "INCIDENT_REPORTED",
          resourceType: "Incident",
          resourceId: incident.id,
          outcome: "SUCCESS",
          ipAddress: req.ip,
          correlationId: req.headers["x-correlation-id"] as string | undefined,
          metadata: { category: body.category, severity: body.severity }
        });

        sendSuccess(req, res, incident, 201);
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    "/",
    ctx.authenticate,
    validateQuery(paginationQuerySchema),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const user = req.user!;
        const { page, limit } = req.query as unknown as z.infer<typeof paginationQuerySchema>;
        const where =
          user.role === UserRole.HOSPITAL_ADMIN ? {} : { reportedById: user.userId };
        const [rows, total] = await Promise.all([
          ctx.prisma.incident.findMany({
            where,
            orderBy: { createdAt: "desc" },
            skip: (page - 1) * limit,
            take: limit
          }),
          ctx.prisma.incident.count({ where })
        ]);
        sendPaginated(req, res, rows, { page, limit, total });
      } catch (err) {
        next(err);
      }
    }
  );

  router.patch(
    "/:id/assign",
    ctx.authenticate,
    requireRole(UserRole.HOSPITAL_ADMIN),
    validateParams(uuidParamSchema),
    validateBody(assignIncidentSchema),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const { id } = req.params as { id: string };
        const { assignedToId } = req.body as z.infer<typeof assignIncidentSchema>;
        const existing = await ctx.prisma.incident.findUnique({ where: { id } });
        if (!existing) {
          throw new AppError(404, "INCIDENT_NOT_FOUND", "Incident not found");
        }
        const updated = await ctx.prisma.incident.update({
          where: { id },
          data: { assignedToId }
        });
        await recordAuditEvent(ctx.prisma, {
          actorId: req.user!.userId,
          actorRole: req.user!.role,
          action: "INCIDENT_ASSIGNED",
          resourceType: "Incident",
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

  router.patch(
    "/:id/status",
    ctx.authenticate,
    requireRole(UserRole.HOSPITAL_ADMIN),
    validateParams(uuidParamSchema),
    validateBody(updateIncidentStatusSchema),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const { id } = req.params as { id: string };
        const body = req.body as z.infer<typeof updateIncidentStatusSchema>;
        const existing = await ctx.prisma.incident.findUnique({ where: { id } });
        if (!existing) {
          throw new AppError(404, "INCIDENT_NOT_FOUND", "Incident not found");
        }
        const allowedNext = INCIDENT_TRANSITIONS[existing.status as IncidentStatus] ?? [];
        if (!allowedNext.includes(body.status)) {
          throw new AppError(
            422,
            "INVALID_STATE_TRANSITION",
            `Cannot transition incident from ${existing.status} to ${body.status}`
          );
        }

        const updated = await ctx.prisma.incident.update({
          where: { id },
          data: {
            status: body.status,
            resolutionNotes: body.resolutionNotes ?? existing.resolutionNotes,
            resolvedAt:
              body.status === IncidentStatus.RESOLVED || body.status === IncidentStatus.CLOSED
                ? new Date()
                : existing.resolvedAt
          }
        });

        await recordAuditEvent(ctx.prisma, {
          actorId: req.user!.userId,
          actorRole: req.user!.role,
          action: "INCIDENT_STATUS_UPDATED",
          resourceType: "Incident",
          resourceId: id,
          outcome: "SUCCESS",
          ipAddress: req.ip,
          correlationId: req.headers["x-correlation-id"] as string | undefined,
          metadata: { from: existing.status, to: body.status }
        });

        sendSuccess(req, res, updated);
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}
