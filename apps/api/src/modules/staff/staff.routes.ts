import crypto from "node:crypto";
import argon2 from "argon2";
import { Router } from "express";
import { z } from "zod";
import { UserRole } from "@medicore/shared-types";
import { createStaffSchema, paginationQuerySchema, uuidParamSchema } from "@medicore/validation";
import type { ApiContext } from "../../types/context.js";
import { type AuthenticatedRequest, requireRole } from "../../middleware/auth.js";
import { validateBody, validateParams, validateQuery } from "../../middleware/validate.js";
import { AppError } from "../../middleware/errorHandler.js";
import { sendPaginated, sendSuccess } from "../../lib/response.js";
import { recordAuditEvent } from "../audit-logs/audit.service.js";

const updateStaffSchema = z.object({
  departmentId: z.string().uuid().optional(),
  specialty: z.string().trim().max(120).optional(),
  phone: z.string().trim().min(7).max(24).optional(),
  isAvailable: z.boolean().optional()
});

const updateStaffStatusSchema = z.object({
  isActive: z.boolean()
});

export function createStaffRouter(ctx: ApiContext): Router {
  const router = Router();

  router.post(
    "/",
    ctx.authenticate,
    requireRole(UserRole.HOSPITAL_ADMIN),
    validateBody(createStaffSchema),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const body = req.body as z.infer<typeof createStaffSchema>;
        const existing = await ctx.prisma.user.findUnique({ where: { email: body.email.toLowerCase() } });
        if (existing) {
          throw new AppError(409, "EMAIL_ALREADY_EXISTS", "Staff email already exists");
        }
        const dept = await ctx.prisma.department.findUnique({ where: { id: body.departmentId } });
        if (!dept) {
          throw new AppError(404, "DEPARTMENT_NOT_FOUND", "Department not found");
        }

        const passwordHash = await argon2.hash(body.password, { type: argon2.argon2id });
        const employeeCode = `EMP-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;

        const profile = await ctx.prisma.$transaction(async (tx) => {
          const user = await tx.user.create({
            data: {
              email: body.email.toLowerCase(),
              passwordHash,
              role: body.role,
              isActive: true
            }
          });
          const staff = await tx.staffProfile.create({
            data: {
              userId: user.id,
              departmentId: body.departmentId,
              employeeCode,
              firstName: body.firstName,
              lastName: body.lastName,
              specialty: body.specialty ?? null,
              licenseNumber: body.licenseNumber ?? null,
              phone: body.phone
            },
            include: { department: true, user: { select: { id: true, email: true, role: true, isActive: true } } }
          });
          await recordAuditEvent(tx, {
            actorId: req.user!.userId,
            actorRole: req.user!.role,
            action: "STAFF_CREATED",
            resourceType: "StaffProfile",
            resourceId: staff.id,
            outcome: "SUCCESS",
            ipAddress: req.ip,
            correlationId: req.headers["x-correlation-id"] as string | undefined,
            metadata: { role: body.role, departmentId: body.departmentId }
          });
          return staff;
        });

        sendSuccess(req, res, profile, 201);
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
              { firstName: { contains: search, mode: "insensitive" as const } },
              { lastName: { contains: search, mode: "insensitive" as const } },
              { specialty: { contains: search, mode: "insensitive" as const } }
            ]
          }
        : {};
      const [rows, total] = await Promise.all([
        ctx.prisma.staffProfile.findMany({
          where,
          include: {
            department: true,
            user: { select: { id: true, email: true, role: true, isActive: true } }
          },
          orderBy: { lastName: "asc" },
          skip: (page - 1) * limit,
          take: limit
        }),
        ctx.prisma.staffProfile.count({ where })
      ]);
      sendPaginated(req, res, rows, { page, limit, total });
    } catch (err) {
      next(err);
    }
  });

  router.get("/:id", ctx.authenticate, validateParams(uuidParamSchema), async (req, res, next) => {
    try {
      const { id } = req.params as { id: string };
      const staff = await ctx.prisma.staffProfile.findUnique({
        where: { id },
        include: {
          department: true,
          user: { select: { id: true, email: true, role: true, isActive: true } }
        }
      });
      if (!staff) {
        throw new AppError(404, "STAFF_NOT_FOUND", "Staff member not found");
      }
      sendSuccess(req, res, staff);
    } catch (err) {
      next(err);
    }
  });

  router.patch(
    "/:id",
    ctx.authenticate,
    requireRole(UserRole.HOSPITAL_ADMIN),
    validateParams(uuidParamSchema),
    validateBody(updateStaffSchema),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const { id } = req.params as { id: string };
        const existing = await ctx.prisma.staffProfile.findUnique({ where: { id } });
        if (!existing) {
          throw new AppError(404, "STAFF_NOT_FOUND", "Staff member not found");
        }
        const updated = await ctx.prisma.staffProfile.update({
          where: { id },
          data: req.body
        });
        await recordAuditEvent(ctx.prisma, {
          actorId: req.user!.userId,
          actorRole: req.user!.role,
          action: "STAFF_UPDATED",
          resourceType: "StaffProfile",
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
    validateBody(updateStaffStatusSchema),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const { id } = req.params as { id: string };
        const { isActive } = req.body as z.infer<typeof updateStaffStatusSchema>;
        const existing = await ctx.prisma.staffProfile.findUnique({ where: { id } });
        if (!existing) {
          throw new AppError(404, "STAFF_NOT_FOUND", "Staff member not found");
        }
        const updatedUser = await ctx.prisma.user.update({
          where: { id: existing.userId },
          data: { isActive },
          select: { id: true, email: true, role: true, isActive: true }
        });
        await recordAuditEvent(ctx.prisma, {
          actorId: req.user!.userId,
          actorRole: req.user!.role,
          action: isActive ? "STAFF_ACTIVATED" : "STAFF_DEACTIVATED",
          resourceType: "StaffProfile",
          resourceId: id,
          outcome: "SUCCESS",
          ipAddress: req.ip,
          correlationId: req.headers["x-correlation-id"] as string | undefined
        });
        sendSuccess(req, res, updatedUser);
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}
