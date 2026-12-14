import { Router } from "express";
import { z } from "zod";
import { UserRole } from "@medicore/shared-types";
import { paginationQuerySchema } from "@medicore/validation";
import type { ApiContext } from "../../types/context.js";
import { requireRole } from "../../middleware/auth.js";
import { validateQuery } from "../../middleware/validate.js";
import { sendPaginated } from "../../lib/response.js";

const auditFilterSchema = paginationQuerySchema.extend({
  actorId: z.string().uuid().optional(),
  resourceType: z.string().trim().max(80).optional(),
  action: z.string().trim().max(80).optional(),
  outcome: z.enum(["SUCCESS", "FAILURE", "DENIED"]).optional()
});

export function createAuditRouter(ctx: ApiContext): Router {
  const router = Router();

  router.get(
    "/",
    ctx.authenticate,
    requireRole(UserRole.HOSPITAL_ADMIN),
    validateQuery(auditFilterSchema),
    async (req, res, next) => {
      try {
        const { page, limit, actorId, resourceType, action, outcome } = req.query as unknown as z.infer<
          typeof auditFilterSchema
        >;
        const where = {
          ...(actorId ? { actorId } : {}),
          ...(resourceType ? { resourceType } : {}),
          ...(action ? { action } : {}),
          ...(outcome ? { outcome } : {})
        };
        const [rows, total] = await Promise.all([
          ctx.prisma.auditLog.findMany({
            where,
            orderBy: { createdAt: "desc" },
            skip: (page - 1) * limit,
            take: limit
          }),
          ctx.prisma.auditLog.count({ where })
        ]);
        sendPaginated(req, res, rows, { page, limit, total });
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}
