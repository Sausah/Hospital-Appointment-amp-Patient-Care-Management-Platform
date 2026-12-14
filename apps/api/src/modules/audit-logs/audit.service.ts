import type { Prisma, PrismaClient } from "@prisma/client";
import { logger } from "../../lib/logger.js";

const REDACTED_KEYS = new Set([
  "password",
  "passwordHash",
  "token",
  "refreshToken",
  "clinicalNotes",
  "chiefComplaint",
  "diagnosis",
  "description",
  "triageNotes",
  "phone",
  "address",
  "dateOfBirth"
]);

export function sanitizeAuditMetadata(
  input?: Record<string, unknown>
): Prisma.InputJsonValue | undefined {
  if (!input) return undefined;
  const output: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input)) {
    if (REDACTED_KEYS.has(key)) {
      output[key] = "[REDACTED]";
    } else if (value && typeof value === "object" && !Array.isArray(value)) {
      output[key] = sanitizeAuditMetadata(value as Record<string, unknown>);
    } else {
      output[key] = value;
    }
  }
  return output as Prisma.InputJsonValue;
}

export interface AuditEventInput {
  actorId?: string | null;
  actorRole: string;
  action: string;
  resourceType: string;
  resourceId?: string | null;
  outcome: "SUCCESS" | "FAILURE" | "DENIED";
  ipAddress?: string | null;
  correlationId?: string | null;
  metadata?: Record<string, unknown>;
}

export async function recordAuditEvent(
  db: PrismaClient | Prisma.TransactionClient,
  event: AuditEventInput
): Promise<void> {
  try {
    await db.auditLog.create({
      data: {
        actorId: event.actorId ?? null,
        actorRole: event.actorRole,
        action: event.action,
        resourceType: event.resourceType,
        resourceId: event.resourceId ?? null,
        outcome: event.outcome,
        ipAddress: event.ipAddress ?? null,
        correlationId: event.correlationId ?? null,
        metadata: sanitizeAuditMetadata(event.metadata)
      }
    });
  } catch (err) {
    logger.error({ err, action: event.action, resourceType: event.resourceType }, "Audit log write failed");
  }
}
