import crypto from "node:crypto";
import jwt, { type SignOptions } from "jsonwebtoken";
import type { AuthUserPayload } from "@medicore/shared-types";
import { env } from "../config/env.js";

export interface DecodedAccessToken extends AuthUserPayload {
  sub: string;
  iat: number;
  exp: number;
}

export interface RefreshTokenPayload {
  sub: string;
  familyId: string;
  jti: string;
  type: "refresh";
  iat?: number;
  exp?: number;
}

export function signAccessToken(payload: AuthUserPayload): string {
  const options: SignOptions = {
    subject: payload.userId,
    jwtid: payload.jti,
    expiresIn: env.JWT_ACCESS_TTL as SignOptions["expiresIn"]
  };
  return jwt.sign(
    {
      userId: payload.userId,
      email: payload.email,
      role: payload.role,
      staffProfileId: payload.staffProfileId ?? null,
      patientProfileId: payload.patientProfileId ?? null,
      departmentId: payload.departmentId ?? null
    },
    env.JWT_ACCESS_SECRET,
    options
  );
}

export function verifyAccessToken(token: string): DecodedAccessToken {
  return jwt.verify(token, env.JWT_ACCESS_SECRET) as DecodedAccessToken;
}

export function signRefreshToken(payload: Omit<RefreshTokenPayload, "type">): string {
  const options: SignOptions = {
    subject: payload.sub,
    jwtid: payload.jti,
    expiresIn: env.JWT_REFRESH_TTL as SignOptions["expiresIn"]
  };
  return jwt.sign(
    {
      familyId: payload.familyId,
      type: "refresh"
    },
    env.JWT_REFRESH_SECRET,
    options
  );
}

export function verifyRefreshToken(token: string): RefreshTokenPayload {
  const decoded = jwt.verify(token, env.JWT_REFRESH_SECRET) as RefreshTokenPayload;
  if (decoded.type !== "refresh") {
    throw new Error("Invalid refresh token type");
  }
  return decoded;
}

export function hashToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken).digest("hex");
}

export function parseDurationSeconds(ttl: string): number {
  const match = /^(\d+)([smhd])$/.exec(ttl.trim());
  if (!match) {
    return 900;
  }
  const amount = Number(match[1]);
  const unit = match[2];
  const multipliers: Record<string, number> = { s: 1, m: 60, h: 3600, d: 86400 };
  return amount * (multipliers[unit ?? "s"] ?? 60);
}
