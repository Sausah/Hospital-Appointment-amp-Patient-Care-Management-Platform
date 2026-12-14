import crypto from "node:crypto";
import argon2 from "argon2";
import { UserRole } from "@medicore/shared-types";
import type { PrismaClient } from "@prisma/client";
import { env } from "../../config/env.js";
import {
  hashToken,
  parseDurationSeconds,
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken
} from "../../lib/tokens.js";
import type { TokenRevocationStore } from "../../lib/redis.js";
import { AppError } from "../../middleware/errorHandler.js";
import { recordAuditEvent } from "../audit-logs/audit.service.js";

const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MINUTES = 15;

export interface AuthContextMeta {
  ipAddress?: string;
  userAgent?: string;
  correlationId?: string;
}

export class AuthService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly revocationStore: TokenRevocationStore
  ) {}

  async registerPatient(
    input: {
      email: string;
      password: string;
      firstName: string;
      lastName: string;
      dateOfBirth: Date;
      gender: "FEMALE" | "MALE" | "NON_BINARY" | "OTHER" | "PREFER_NOT_TO_SAY";
      phone: string;
      address: string;
      emergencyContactName: string;
      emergencyContactPhone: string;
      bloodGroup: string;
    },
    meta: AuthContextMeta
  ) {
    const existing = await this.prisma.user.findUnique({ where: { email: input.email.toLowerCase() } });
    if (existing) {
      throw new AppError(409, "EMAIL_ALREADY_EXISTS", "An account with this email already exists");
    }

    const passwordHash = await argon2.hash(input.password, { type: argon2.argon2id });
    const mrn = `SYN-MRN-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;

    const created = await this.prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          email: input.email.toLowerCase(),
          passwordHash,
          role: UserRole.PATIENT,
          isActive: true
        }
      });

      const patient = await tx.patient.create({
        data: {
          userId: user.id,
          mrn,
          firstName: input.firstName,
          lastName: input.lastName,
          dateOfBirth: input.dateOfBirth,
          gender: input.gender,
          phone: input.phone,
          email: user.email,
          address: input.address,
          bloodGroup: input.bloodGroup,
          emergencyContactName: input.emergencyContactName,
          emergencyContactPhone: input.emergencyContactPhone,
          isSynthetic: true
        }
      });

      await recordAuditEvent(tx, {
        actorId: user.id,
        actorRole: UserRole.PATIENT,
        action: "PATIENT_ACCOUNT_REGISTERED",
        resourceType: "Patient",
        resourceId: patient.id,
        outcome: "SUCCESS",
        ipAddress: meta.ipAddress,
        correlationId: meta.correlationId,
        metadata: { mrn }
      });

      return { user, patient };
    });

    const tokens = await this.issueSessionTokens(
      {
        id: created.user.id,
        email: created.user.email,
        role: UserRole.PATIENT,
        patientProfileId: created.patient.id,
        staffProfileId: null,
        departmentId: null
      },
      meta
    );

    return {
      user: {
        id: created.user.id,
        email: created.user.email,
        role: created.user.role,
        patientProfileId: created.patient.id
      },
      ...tokens
    };
  }

  async login(email: string, password: string, meta: AuthContextMeta) {
    const normalizedEmail = email.toLowerCase();
    const user = await this.prisma.user.findUnique({
      where: { email: normalizedEmail },
      include: { patientProfile: true, staffProfile: true }
    });

    if (!user || !user.isActive) {
      await recordAuditEvent(this.prisma, {
        actorId: user?.id ?? null,
        actorRole: user?.role ?? "ANONYMOUS",
        action: "AUTH_LOGIN_FAILED",
        resourceType: "User",
        resourceId: user?.id ?? null,
        outcome: "DENIED",
        ipAddress: meta.ipAddress,
        correlationId: meta.correlationId
      });
      throw new AppError(401, "INVALID_CREDENTIALS", "Invalid email or password");
    }

    if (user.lockedUntil && user.lockedUntil > new Date()) {
      throw new AppError(423, "ACCOUNT_LOCKED", "Account temporarily locked due to failed logins");
    }

    const valid = await argon2.verify(user.passwordHash, password);
    if (!valid) {
      const nextAttempts = user.failedLoginAttempts + 1;
      const shouldLock = nextAttempts >= MAX_FAILED_ATTEMPTS;
      await this.prisma.user.update({
        where: { id: user.id },
        data: {
          failedLoginAttempts: nextAttempts,
          lockedUntil: shouldLock ? new Date(Date.now() + LOCKOUT_MINUTES * 60 * 1000) : null
        }
      });
      await recordAuditEvent(this.prisma, {
        actorId: user.id,
        actorRole: user.role,
        action: "AUTH_LOGIN_FAILED",
        resourceType: "User",
        resourceId: user.id,
        outcome: "DENIED",
        ipAddress: meta.ipAddress,
        correlationId: meta.correlationId,
        metadata: { failedAttempts: nextAttempts, locked: shouldLock }
      });
      throw new AppError(401, "INVALID_CREDENTIALS", "Invalid email or password");
    }

    await this.prisma.user.update({
      where: { id: user.id },
      data: {
        failedLoginAttempts: 0,
        lockedUntil: null,
        lastLoginAt: new Date()
      }
    });

    const tokens = await this.issueSessionTokens(
      {
        id: user.id,
        email: user.email,
        role: user.role as UserRole,
        patientProfileId: user.patientProfile?.id ?? null,
        staffProfileId: user.staffProfile?.id ?? null,
        departmentId: user.staffProfile?.departmentId ?? null
      },
      meta
    );

    await recordAuditEvent(this.prisma, {
      actorId: user.id,
      actorRole: user.role,
      action: "AUTH_LOGIN_SUCCESS",
      resourceType: "User",
      resourceId: user.id,
      outcome: "SUCCESS",
      ipAddress: meta.ipAddress,
      correlationId: meta.correlationId
    });

    return {
      user: {
        id: user.id,
        email: user.email,
        role: user.role,
        patientProfileId: user.patientProfile?.id ?? null,
        staffProfileId: user.staffProfile?.id ?? null,
        departmentId: user.staffProfile?.departmentId ?? null
      },
      ...tokens
    };
  }

  async refresh(rawRefreshToken: string, meta: AuthContextMeta) {
    let decodedSub: string;
    try {
      const decoded = verifyRefreshToken(rawRefreshToken);
      decodedSub = decoded.sub;
    } catch {
      throw new AppError(401, "INVALID_REFRESH_TOKEN", "Invalid or expired refresh token");
    }

    const tokenHash = hashToken(rawRefreshToken);
    const existing = await this.prisma.refreshToken.findUnique({
      where: { tokenHash },
      include: {
        user: { include: { patientProfile: true, staffProfile: true } }
      }
    });

    if (!existing || existing.userId !== decodedSub) {
      throw new AppError(401, "INVALID_REFRESH_TOKEN", "Refresh token not recognized");
    }

    if (existing.revokedAt || existing.replacedById) {
      await this.prisma.refreshToken.updateMany({
        where: { familyId: existing.familyId, revokedAt: null },
        data: { revokedAt: new Date() }
      });
      await this.revocationStore.revokeUserBefore(
        existing.userId,
        Math.floor(Date.now() / 1000),
        parseDurationSeconds(env.JWT_ACCESS_TTL)
      );
      await recordAuditEvent(this.prisma, {
        actorId: existing.userId,
        actorRole: existing.user.role,
        action: "REFRESH_TOKEN_REUSE_DETECTED",
        resourceType: "RefreshToken",
        resourceId: existing.id,
        outcome: "DENIED",
        ipAddress: meta.ipAddress,
        correlationId: meta.correlationId,
        metadata: { familyId: existing.familyId }
      });
      throw new AppError(401, "TOKEN_REUSE_DETECTED", "Refresh token reuse detected; session family revoked");
    }

    if (existing.expiresAt <= new Date() || !existing.user.isActive) {
      throw new AppError(401, "REFRESH_TOKEN_EXPIRED", "Refresh token has expired");
    }

    const newRefreshJti = crypto.randomUUID();
    const newAccessJti = crypto.randomUUID();
    const newRawRefresh = signRefreshToken({
      sub: existing.userId,
      familyId: existing.familyId,
      jti: newRefreshJti
    });
    const newHash = hashToken(newRawRefresh);
    const refreshTtlSec = parseDurationSeconds(env.JWT_REFRESH_TTL);

    await this.prisma.$transaction(async (tx) => {
      const replacement = await tx.refreshToken.create({
        data: {
          userId: existing.userId,
          tokenHash: newHash,
          familyId: existing.familyId,
          expiresAt: new Date(Date.now() + refreshTtlSec * 1000),
          ipAddress: meta.ipAddress ?? null,
          userAgent: meta.userAgent ?? null
        }
      });

      await tx.refreshToken.update({
        where: { id: existing.id },
        data: {
          revokedAt: new Date(),
          replacedById: replacement.id
        }
      });
    });

    const accessToken = signAccessToken({
      userId: existing.user.id,
      email: existing.user.email,
      role: existing.user.role as UserRole,
      patientProfileId: existing.user.patientProfile?.id ?? null,
      staffProfileId: existing.user.staffProfile?.id ?? null,
      departmentId: existing.user.staffProfile?.departmentId ?? null,
      jti: newAccessJti
    });

    return {
      accessToken,
      refreshToken: newRawRefresh
    };
  }

  async logout(userId: string, accessJti: string, rawRefreshToken: string | undefined, meta: AuthContextMeta) {
    const accessTtlSec = parseDurationSeconds(env.JWT_ACCESS_TTL);
    await this.revocationStore.revokeJti(accessJti, accessTtlSec);

    if (rawRefreshToken) {
      const tokenHash = hashToken(rawRefreshToken);
      await this.prisma.refreshToken.updateMany({
        where: { tokenHash, userId, revokedAt: null },
        data: { revokedAt: new Date() }
      });
    }

    await recordAuditEvent(this.prisma, {
      actorId: userId,
      actorRole: "AUTHENTICATED",
      action: "AUTH_LOGOUT",
      resourceType: "User",
      resourceId: userId,
      outcome: "SUCCESS",
      ipAddress: meta.ipAddress,
      correlationId: meta.correlationId
    });
  }

  async logoutAll(userId: string, role: UserRole, meta: AuthContextMeta) {
    const accessTtlSec = parseDurationSeconds(env.JWT_ACCESS_TTL);
    await this.revocationStore.revokeUserBefore(userId, Math.floor(Date.now() / 1000), accessTtlSec);
    await this.prisma.refreshToken.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() }
    });

    await recordAuditEvent(this.prisma, {
      actorId: userId,
      actorRole: role,
      action: "AUTH_LOGOUT_ALL",
      resourceType: "User",
      resourceId: userId,
      outcome: "SUCCESS",
      ipAddress: meta.ipAddress,
      correlationId: meta.correlationId
    });
  }

  private async issueSessionTokens(
    user: {
      id: string;
      email: string;
      role: UserRole;
      patientProfileId: string | null;
      staffProfileId: string | null;
      departmentId: string | null;
    },
    meta: AuthContextMeta
  ) {
    const familyId = crypto.randomUUID();
    const accessJti = crypto.randomUUID();
    const refreshJti = crypto.randomUUID();
    const refreshTtlSec = parseDurationSeconds(env.JWT_REFRESH_TTL);

    const accessToken = signAccessToken({
      userId: user.id,
      email: user.email,
      role: user.role,
      patientProfileId: user.patientProfileId,
      staffProfileId: user.staffProfileId,
      departmentId: user.departmentId,
      jti: accessJti
    });

    const refreshToken = signRefreshToken({
      sub: user.id,
      familyId,
      jti: refreshJti
    });

    await this.prisma.refreshToken.create({
      data: {
        userId: user.id,
        tokenHash: hashToken(refreshToken),
        familyId,
        expiresAt: new Date(Date.now() + refreshTtlSec * 1000),
        ipAddress: meta.ipAddress ?? null,
        userAgent: meta.userAgent ?? null
      }
    });

    return { accessToken, refreshToken };
  }
}
