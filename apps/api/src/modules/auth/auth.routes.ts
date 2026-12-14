import { Router } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { loginSchema, registerPatientAccountSchema } from "@medicore/validation";
import { env } from "../../config/env.js";
import type { ApiContext } from "../../types/context.js";
import type { AuthenticatedRequest } from "../../middleware/auth.js";
import { validateBody } from "../../middleware/validate.js";
import { sendSuccess } from "../../lib/response.js";
import { AuthService } from "./auth.service.js";

const refreshSchema = z.object({
  refreshToken: z.string().min(10)
});

const logoutSchema = z.object({
  refreshToken: z.string().optional()
});

export function createAuthRouter(ctx: ApiContext): Router {
  const router = Router();
  const authService = new AuthService(ctx.prisma, ctx.revocationStore);

  const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: env.NODE_ENV === "test" ? 100 : 15,
    standardHeaders: true,
    legacyHeaders: false
  });

  router.post(
    "/register",
    validateBody(registerPatientAccountSchema),
    async (req, res, next) => {
      try {
        const result = await authService.registerPatient(req.body, {
          ipAddress: req.ip,
          userAgent: req.headers["user-agent"],
          correlationId: req.headers["x-correlation-id"] as string | undefined
        });
        sendSuccess(req, res, result, 201);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post("/login", loginLimiter, validateBody(loginSchema), async (req, res, next) => {
    try {
      const { email, password } = req.body as z.infer<typeof loginSchema>;
      const result = await authService.login(email, password, {
        ipAddress: req.ip,
        userAgent: req.headers["user-agent"],
        correlationId: req.headers["x-correlation-id"] as string | undefined
      });
      sendSuccess(req, res, result);
    } catch (err) {
      next(err);
    }
  });

  router.post("/refresh", validateBody(refreshSchema), async (req, res, next) => {
    try {
      const { refreshToken } = req.body as z.infer<typeof refreshSchema>;
      const result = await authService.refresh(refreshToken, {
        ipAddress: req.ip,
        userAgent: req.headers["user-agent"],
        correlationId: req.headers["x-correlation-id"] as string | undefined
      });
      sendSuccess(req, res, result);
    } catch (err) {
      next(err);
    }
  });

  router.post("/logout", ctx.authenticate, validateBody(logoutSchema), async (req: AuthenticatedRequest, res, next) => {
    try {
      const { refreshToken } = req.body as z.infer<typeof logoutSchema>;
      await authService.logout(req.user!.userId, req.user!.jti, refreshToken, {
        ipAddress: req.ip,
        correlationId: req.headers["x-correlation-id"] as string | undefined
      });
      sendSuccess(req, res, { revoked: true });
    } catch (err) {
      next(err);
    }
  });

  router.post("/logout-all", ctx.authenticate, async (req: AuthenticatedRequest, res, next) => {
    try {
      await authService.logoutAll(req.user!.userId, req.user!.role, {
        ipAddress: req.ip,
        correlationId: req.headers["x-correlation-id"] as string | undefined
      });
      sendSuccess(req, res, { revokedAll: true });
    } catch (err) {
      next(err);
    }
  });

  router.get("/me", ctx.authenticate, (req: AuthenticatedRequest, res) => {
    sendSuccess(req, res, req.user);
  });

  return router;
}
