import type { NextFunction, Request, Response } from "express";
import type { AuthUserPayload, UserRole } from "@medicore/shared-types";
import { AppError } from "./errorHandler.js";
import { verifyAccessToken } from "../lib/tokens.js";
import type { TokenRevocationStore } from "../lib/redis.js";

export interface AuthenticatedRequest extends Request {
  user?: AuthUserPayload & { iat: number; exp: number };
}

export function createAuthenticateMiddleware(revocationStore: TokenRevocationStore) {
  return async (req: AuthenticatedRequest, _res: Response, next: NextFunction): Promise<void> => {
    const header = req.headers.authorization;
    if (!header || !header.startsWith("Bearer ")) {
      next(new AppError(401, "UNAUTHORIZED", "Missing or invalid authorization header"));
      return;
    }

    const token = header.slice("Bearer ".length).trim();
    try {
      const decoded = verifyAccessToken(token);
      if (await revocationStore.isJtiRevoked(decoded.jti)) {
        next(new AppError(401, "TOKEN_REVOKED", "Session token has been revoked"));
        return;
      }

      const revokedBefore = await revocationStore.getUserRevokedBefore(decoded.userId);
      if (revokedBefore !== null && decoded.iat <= revokedBefore) {
        next(new AppError(401, "SESSION_REVOKED", "All user sessions were revoked"));
        return;
      }

      req.user = {
        userId: decoded.userId,
        email: decoded.email,
        role: decoded.role,
        staffProfileId: decoded.staffProfileId,
        patientProfileId: decoded.patientProfileId,
        departmentId: decoded.departmentId,
        jti: decoded.jti,
        iat: decoded.iat,
        exp: decoded.exp
      };
      next();
    } catch {
      next(new AppError(401, "INVALID_TOKEN", "Invalid or expired access token"));
    }
  };
}

export function requireRole(...allowedRoles: UserRole[]) {
  return (req: AuthenticatedRequest, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      next(new AppError(401, "UNAUTHORIZED", "Authentication required"));
      return;
    }
    if (!allowedRoles.includes(req.user.role)) {
      next(new AppError(403, "FORBIDDEN", "Insufficient role permissions"));
      return;
    }
    next();
  };
}
