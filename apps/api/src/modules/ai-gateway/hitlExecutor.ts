import crypto from "node:crypto";
import {
  AppointmentStatus,
  IncidentCategory,
  IncidentSeverity,
  IncidentStatus,
  UserRole
} from "@medicore/shared-types";
import { z } from "zod";
import { AppError } from "../../middleware/errorHandler.js";
import type { ApiContext } from "../../types/context.js";
import { recordAuditEvent } from "../audit-logs/audit.service.js";

const bookingArgsSchema = z.object({
  patientId: z.string().uuid().optional(),
  doctorId: z.string().uuid().optional(),
  departmentId: z.string().uuid().optional(),
  department: z.string().trim().optional(),
  requestedDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  startAt: z.coerce.date().optional(),
  endAt: z.coerce.date().optional(),
  reason: z.string().trim().min(3).max(500).default("AI-assisted scheduling request")
});

const incidentArgsSchema = z.object({
  category: z.nativeEnum(IncidentCategory).default(IncidentCategory.SYSTEM),
  severity: z.nativeEnum(IncidentSeverity).default(IncidentSeverity.MEDIUM),
  title: z.string().trim().min(4).max(160),
  description: z.string().trim().min(4).max(3000).optional()
});

export interface HitlActor {
  userId: string;
  role: UserRole;
  patientProfileId?: string | null;
}

export function signInternalPayload(rawBody: string, secret: string, timestampSec = Math.floor(Date.now() / 1000)): string {
  const hmac = crypto.createHmac("sha256", secret).update(`${timestampSec}.${rawBody}`).digest("hex");
  return `t=${timestampSec},v1=${hmac}`;
}

export function verifyInternalSignature(
  header: string | undefined,
  rawBody: string,
  secret: string,
  nowSec = Math.floor(Date.now() / 1000)
): boolean {
  if (!header) return false;
  const parts = Object.fromEntries(
    header.split(",").map((kv) => {
      const [k, v] = kv.trim().split("=");
      return [k, v];
    })
  );
  const ts = Number(parts.t);
  const sig = parts.v1;
  if (!Number.isFinite(ts) || !sig || Math.abs(nowSec - ts) > 60) {
    return false;
  }
  const expected = crypto.createHmac("sha256", secret).update(`${ts}.${rawBody}`).digest("hex");
  const expectedBuf = Buffer.from(expected, "utf8");
  const sigBuf = Buffer.from(sig, "utf8");
  if (expectedBuf.length !== sigBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, sigBuf);
}

export async function executeHitlToolInDb(
  ctx: ApiContext,
  actor: HitlActor,
  toolName: string,
  toolArgs: Record<string, unknown>,
  meta: { ipAddress?: string; correlationId?: string }
): Promise<Record<string, unknown>> {
  if (toolName === "propose_incident_report") {
    const parsed = incidentArgsSchema.parse(toolArgs);
    const incident = await ctx.prisma.$transaction(async (tx) => {
      const created = await tx.incident.create({
        data: {
          reportedById: actor.userId,
          category: parsed.category,
          severity: parsed.severity,
          status: IncidentStatus.OPEN,
          title: parsed.title,
          description: parsed.description ?? `Created via HITL approval for tool ${toolName}`
        }
      });

      await recordAuditEvent(tx, {
        actorId: actor.userId,
        actorRole: actor.role,
        action: "AI_HITL_INCIDENT_CREATED",
        resourceType: "Incident",
        resourceId: created.id,
        outcome: "SUCCESS",
        ipAddress: meta.ipAddress,
        correlationId: meta.correlationId
      });

      return created;
    });

    return {
      executed: true,
      persisted: true,
      resourceType: "Incident",
      resourceId: incident.id,
      status: incident.status
    };
  }

  if (toolName === "propose_appointment_booking") {
    if (
      actor.role !== UserRole.PATIENT &&
      actor.role !== UserRole.RECEPTIONIST &&
      actor.role !== UserRole.HOSPITAL_ADMIN
    ) {
      throw new AppError(403, "FORBIDDEN", "Role not permitted to execute appointment booking");
    }

    const parsed = bookingArgsSchema.parse(toolArgs);
    const targetPatientId =
      actor.role === UserRole.PATIENT ? actor.patientProfileId : parsed.patientId;

    if (!targetPatientId) {
      throw new AppError(400, "MISSING_PATIENT_ID", "patientId is required to execute booking");
    }
    if (actor.role === UserRole.PATIENT && parsed.patientId && parsed.patientId !== actor.patientProfileId) {
      throw new AppError(403, "IDOR_FORBIDDEN", "Patients may only book appointments for themselves");
    }

    const startAt =
      parsed.startAt ??
      new Date(`${parsed.requestedDate ?? new Date(Date.now() + 86_400_000).toISOString().slice(0, 10)}T10:00:00.000Z`);
    const endAt = parsed.endAt ?? new Date(startAt.getTime() + 30 * 60 * 1000);
    if (endAt <= startAt) {
      throw new AppError(400, "INVALID_TIME_WINDOW", "endAt must be after startAt");
    }

    const appointment = await ctx.prisma.$transaction(async (tx) => {
      const patient = await tx.patient.findUnique({ where: { id: targetPatientId } });
      if (!patient) throw new AppError(404, "PATIENT_NOT_FOUND", "Patient not found");

      let departmentId = parsed.departmentId;
      if (!departmentId && parsed.department) {
        const dept = await tx.department.findFirst({
          where: { name: { contains: parsed.department, mode: "insensitive" } }
        });
        departmentId = dept?.id;
      }
      if (!departmentId) {
        const fallbackDept = await tx.department.findFirst({ where: { isActive: true } });
        departmentId = fallbackDept?.id;
      }
      if (!departmentId) {
        throw new AppError(404, "DEPARTMENT_NOT_FOUND", "No active department found for booking");
      }

      let doctorId = parsed.doctorId;
      if (!doctorId) {
        const doc = await tx.staffProfile.findFirst({
          where: { departmentId, isAvailable: true }
        });
        doctorId = doc?.id;
      }
      if (!doctorId) {
        throw new AppError(404, "DOCTOR_NOT_FOUND", "No available doctor found in department");
      }

      const activeStatuses = {
        notIn: [AppointmentStatus.CANCELLED, AppointmentStatus.NO_SHOW]
      };
      const doctorConflict = await tx.appointment.findFirst({
        where: {
          doctorId,
          status: activeStatuses,
          startAt: { lt: endAt },
          endAt: { gt: startAt }
        }
      });
      if (doctorConflict) {
        throw new AppError(409, "DOCTOR_SCHEDULE_CONFLICT", "Doctor already has an overlapping appointment");
      }

      const patientConflict = await tx.appointment.findFirst({
        where: {
          patientId: targetPatientId,
          status: activeStatuses,
          startAt: { lt: endAt },
          endAt: { gt: startAt }
        }
      });
      if (patientConflict) {
        throw new AppError(409, "DUPLICATE_PATIENT_BOOKING", "Patient already has an overlapping appointment");
      }

      const created = await tx.appointment.create({
        data: {
          patientId: targetPatientId,
          doctorId,
          departmentId,
          startAt,
          endAt,
          reason: parsed.reason,
          status:
            actor.role === UserRole.PATIENT
              ? AppointmentStatus.REQUESTED
              : AppointmentStatus.CONFIRMED
        }
      });

      await recordAuditEvent(tx, {
        actorId: actor.userId,
        actorRole: actor.role,
        action: "AI_HITL_APPOINTMENT_CREATED",
        resourceType: "Appointment",
        resourceId: created.id,
        outcome: "SUCCESS",
        ipAddress: meta.ipAddress,
        correlationId: meta.correlationId,
        metadata: { patientId: targetPatientId, doctorId }
      });

      return created;
    });

    await ctx.notifications.enqueue({
      userId: actor.userId,
      channel: "EMAIL_SANDBOX",
      subject: "MediCore AI-Assisted Appointment Confirmed",
      body: `Appointment ${appointment.id} scheduled for ${appointment.startAt.toISOString()} following human approval.`,
      metadata: { appointmentId: appointment.id }
    });

    return {
      executed: true,
      persisted: true,
      resourceType: "Appointment",
      resourceId: appointment.id,
      status: appointment.status,
      startAt: appointment.startAt.toISOString()
    };
  }

  throw new AppError(400, "UNKNOWN_HITL_TOOL", `Unsupported HITL tool: ${toolName}`);
}
