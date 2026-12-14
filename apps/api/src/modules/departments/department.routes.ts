import { Router } from "express";
import { z } from "zod";
import { UserRole } from "@medicore/shared-types";
import { createDepartmentSchema, paginationQuerySchema, uuidParamSchema } from "@medicore/validation";
import type { ApiContext } from "../../types/context.js";
import { type AuthenticatedRequest, requireRole } from "../../middleware/auth.js";
import { validateBody, validateParams, validateQuery } from "../../middleware/validate.js";
import { AppError } from "../../middleware/errorHandler.js";
import { sendPaginated, sendSuccess } from "../../lib/response.js";
import { recordAuditEvent } from "../audit-logs/audit.service.js";

const updateDepartmentSchema = createDepartmentSchema.partial();

export function createDepartmentRouter(ctx: ApiContext): Router {
  const router = Router();

  router.post(
    "/",
    ctx.authenticate,
    requireRole(UserRole.HOSPITAL_ADMIN),
    validateBody(createDepartmentSchema),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const body = req.body as z.infer<typeof createDepartmentSchema>;
        const existing = await ctx.prisma.department.findUnique({ where: { code: body.code } });
        if (existing) {
          throw new AppError(409, "DEPARTMENT_EXISTS", "Department code already exists");
        }
        const department = await ctx.prisma.department.create({ data: body });
        await recordAuditEvent(ctx.prisma, {
          actorId: req.user!.userId,
          actorRole: req.user!.role,
          action: "DEPARTMENT_CREATED",
          resourceType: "Department",
          resourceId: department.id,
          outcome: "SUCCESS",
          ipAddress: req.ip,
          correlationId: req.headers["x-correlation-id"] as string | undefined
        });
        sendSuccess(req, res, department, 201);
      } catch (err) {
        next(err);
      }
    }
  );

  router.get("/", ctx.authenticate, validateQuery(paginationQuerySchema), async (req, res, next) => {
    try {
      const { page, limit, search } = req.query as unknown as z.infer<typeof paginationQuerySchema>;
      const where = search
        ? {
            OR: [
              { name: { contains: search, mode: "insensitive" as const } },
              { code: { contains: search, mode: "insensitive" as const } }
            ]
          }
        : {};
      const [rows, total] = await Promise.all([
        ctx.prisma.department.findMany({
          where,
          orderBy: { name: "asc" },
          skip: (page - 1) * limit,
          take: limit
        }),
        ctx.prisma.department.count({ where })
      ]);
      sendPaginated(req, res, rows, { page, limit, total });
    } catch (err) {
      next(err);
    }
  });

  router.patch(
    "/:id",
    ctx.authenticate,
    requireRole(UserRole.HOSPITAL_ADMIN),
    validateParams(uuidParamSchema),
    validateBody(updateDepartmentSchema),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const { id } = req.params as { id: string };
        const existing = await ctx.prisma.department.findUnique({ where: { id } });
        if (!existing) {
          throw new AppError(404, "DEPARTMENT_NOT_FOUND", "Department not found");
        }
        const updated = await ctx.prisma.department.update({ where: { id }, data: req.body });
        await recordAuditEvent(ctx.prisma, {
          actorId: req.user!.userId,
          actorRole: req.user!.role,
          action: "DEPARTMENT_UPDATED",
          resourceType: "Department",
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

  return router;
}
