import { Router } from "express";
import { z } from "zod";
import { UserRole } from "@medicore/shared-types";
import { paginationQuerySchema, uuidParamSchema } from "@medicore/validation";
import type { ApiContext } from "../../types/context.js";
import { type AuthenticatedRequest, requireRole } from "../../middleware/auth.js";
import { validateParams, validateQuery } from "../../middleware/validate.js";
import { AppError } from "../../middleware/errorHandler.js";
import { sendPaginated, sendSuccess } from "../../lib/response.js";

export function createNotificationRouter(ctx: ApiContext): Router {
  const router = Router();

  router.get("/", ctx.authenticate, validateQuery(paginationQuerySchema), async (req: AuthenticatedRequest, res, next) => {
    try {
      const user = req.user!;
      const { page, limit } = req.query as unknown as z.infer<typeof paginationQuerySchema>;
      const where = { userId: user.userId };
      const [rows, total] = await Promise.all([
        ctx.prisma.notification.findMany({
          where,
          orderBy: { createdAt: "desc" },
          skip: (page - 1) * limit,
          take: limit
        }),
        ctx.prisma.notification.count({ where })
      ]);
      sendPaginated(req, res, rows, { page, limit, total });
    } catch (err) {
      next(err);
    }
  });

  router.patch("/:id/read", ctx.authenticate, validateParams(uuidParamSchema), async (req: AuthenticatedRequest, res, next) => {
    try {
      const user = req.user!;
      const { id } = req.params as { id: string };
      const existing = await ctx.prisma.notification.findUnique({ where: { id } });
      if (!existing) throw new AppError(404, "NOTIFICATION_NOT_FOUND", "Notification not found");
      if (existing.userId !== user.userId) {
        throw new AppError(403, "IDOR_FORBIDDEN", "Cannot mark another user's notification read");
      }
      const updated = await ctx.prisma.notification.update({
        where: { id },
        data: { status: "READ", readAt: new Date() }
      });
      sendSuccess(req, res, updated);
    } catch (err) {
      next(err);
    }
  });

  router.get(
    "/sandbox-outbox",
    ctx.authenticate,
    requireRole(UserRole.HOSPITAL_ADMIN),
    validateQuery(paginationQuerySchema),
    async (req, res, next) => {
      try {
        const { page, limit } = req.query as unknown as z.infer<typeof paginationQuerySchema>;
        const where = { channel: { in: ["EMAIL_SANDBOX" as const, "SMS_SANDBOX" as const] } };
        const [rows, total] = await Promise.all([
          ctx.prisma.notification.findMany({
            where,
            orderBy: { createdAt: "desc" },
            skip: (page - 1) * limit,
            take: limit
          }),
          ctx.prisma.notification.count({ where })
        ]);
        sendPaginated(req, res, rows, { page, limit, total });
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}
