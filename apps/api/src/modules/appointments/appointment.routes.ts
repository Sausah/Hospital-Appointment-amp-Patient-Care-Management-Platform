import { Router } from "express";
import { z } from "zod";
import { AppointmentStatus, UserRole } from "@medicore/shared-types";
import {
  createAppointmentSchema,
  paginationQuerySchema,
  updateAppointmentStatusSchema,
  uuidParamSchema
} from "@medicore/validation";
import type { ApiContext } from "../../types/context.js";
import { type AuthenticatedRequest, requireRole } from "../../middleware/auth.js";
import { validateBody, validateParams, validateQuery } from "../../middleware/validate.js";
import { AppError } from "../../middleware/errorHandler.js";
import { sendPaginated, sendSuccess } from "../../lib/response.js";
import { recordAuditEvent } from "../audit-logs/audit.service.js";

const APPOINTMENT_TRANSITIONS: Record<AppointmentStatus, AppointmentStatus[]> = {
  [AppointmentStatus.REQUESTED]: [AppointmentStatus.CONFIRMED, AppointmentStatus.CANCELLED],
  [AppointmentStatus.CONFIRMED]: [
    AppointmentStatus.CHECKED_IN,
    AppointmentStatus.CANCELLED,
    AppointmentStatus.NO_SHOW
  ],
  [AppointmentStatus.CHECKED_IN]: [
    AppointmentStatus.IN_PROGRESS,
    AppointmentStatus.CANCELLED,
    AppointmentStatus.NO_SHOW
  ],
  [AppointmentStatus.IN_PROGRESS]: [AppointmentStatus.COMPLETED],
  [AppointmentStatus.COMPLETED]: [],
  [AppointmentStatus.CANCELLED]: [],
  [AppointmentStatus.NO_SHOW]: []
};

const rescheduleSchema = z
  .object({
    startAt: z.coerce.date(),
    endAt: z.coerce.date()
  })
  .refine((d) => d.endAt > d.startAt, { message: "endAt must be after startAt", path: ["endAt"] });

export function createAppointmentRouter(ctx: ApiContext): Router {
  const router = Router();

  router.post(
    "/",
    ctx.authenticate,
    requireRole(UserRole.PATIENT, UserRole.RECEPTIONIST, UserRole.HOSPITAL_ADMIN),
    validateBody(createAppointmentSchema),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const user = req.user!;
        const body = req.body as z.infer<typeof createAppointmentSchema>;
        const targetPatientId =
          user.role === UserRole.PATIENT ? user.patientProfileId : body.patientId;

        if (!targetPatientId) {
          throw new AppError(400, "MISSING_PATIENT_ID", "patientId is required");
        }
        if (user.role === UserRole.PATIENT && body.patientId && body.patientId !== user.patientProfileId) {
          throw new AppError(403, "IDOR_FORBIDDEN", "Patients may only book appointments for themselves");
        }

        const appointment = await ctx.prisma.$transaction(async (tx) => {
          const [patient, doctor] = await Promise.all([
            tx.patient.findUnique({ where: { id: targetPatientId } }),
            tx.staffProfile.findUnique({ where: { id: body.doctorId } })
          ]);
          if (!patient) throw new AppError(404, "PATIENT_NOT_FOUND", "Patient not found");
          if (!doctor) throw new AppError(404, "DOCTOR_NOT_FOUND", "Doctor not found");

          const activeStatuses = {
            notIn: [AppointmentStatus.CANCELLED, AppointmentStatus.NO_SHOW]
          };

          const doctorConflict = await tx.appointment.findFirst({
            where: {
              doctorId: body.doctorId,
              status: activeStatuses,
              startAt: { lt: body.endAt },
              endAt: { gt: body.startAt }
            }
          });
          if (doctorConflict) {
            throw new AppError(
              409,
              "DOCTOR_SCHEDULE_CONFLICT",
              "Doctor already has an overlapping appointment in this time window"
            );
          }

          const patientConflict = await tx.appointment.findFirst({
            where: {
              patientId: targetPatientId,
              status: activeStatuses,
              startAt: { lt: body.endAt },
              endAt: { gt: body.startAt }
            }
          });
          if (patientConflict) {
            throw new AppError(
              409,
              "DUPLICATE_PATIENT_BOOKING",
              "Patient already has an overlapping appointment in this time window"
            );
          }

          const created = await tx.appointment.create({
            data: {
              patientId: targetPatientId,
              doctorId: body.doctorId,
              departmentId: body.departmentId,
              startAt: body.startAt,
              endAt: body.endAt,
              reason: body.reason,
              status:
                user.role === UserRole.PATIENT
                  ? AppointmentStatus.REQUESTED
                  : AppointmentStatus.CONFIRMED
            }
          });

          await recordAuditEvent(tx, {
            actorId: user.userId,
            actorRole: user.role,
            action: "APPOINTMENT_CREATED",
            resourceType: "Appointment",
            resourceId: created.id,
            outcome: "SUCCESS",
            ipAddress: req.ip,
            correlationId: req.headers["x-correlation-id"] as string | undefined,
            metadata: { doctorId: body.doctorId, patientId: targetPatientId }
          });

          return created;
        });

        await ctx.notifications.enqueue({
          userId: user.userId,
          channel: "EMAIL_SANDBOX",
          subject: "MediCore Appointment Scheduled",
          body: `Appointment ${appointment.id} scheduled for ${appointment.startAt.toISOString()}.`,
          metadata: { appointmentId: appointment.id }
        });

        sendSuccess(req, res, appointment, 201);
      } catch (err) {
        next(err);
      }
    }
  );

  router.get("/", ctx.authenticate, validateQuery(paginationQuerySchema), async (req: AuthenticatedRequest, res, next) => {
    try {
      const user = req.user!;
      const { page, limit } = req.query as unknown as z.infer<typeof paginationQuerySchema>;
      let where: Record<string, unknown> = {};
      if (user.role === UserRole.PATIENT) {
        where = { patientId: user.patientProfileId ?? "__none__" };
      } else if (user.role === UserRole.DOCTOR) {
        where = { doctorId: user.staffProfileId ?? "__none__" };
      } else if (user.role === UserRole.NURSE && user.departmentId) {
        where = { departmentId: user.departmentId };
      }

      const [rows, total] = await Promise.all([
        ctx.prisma.appointment.findMany({
          where,
          include: {
            patient: { select: { id: true, mrn: true, firstName: true, lastName: true } },
            doctor: { select: { id: true, firstName: true, lastName: true, specialty: true } },
            department: { select: { id: true, code: true, name: true } }
          },
          orderBy: { startAt: "asc" },
          skip: (page - 1) * limit,
          take: limit
        }),
        ctx.prisma.appointment.count({ where })
      ]);

      sendPaginated(req, res, rows, { page, limit, total });
    } catch (err) {
      next(err);
    }
  });

  router.patch(
    "/:id/status",
    ctx.authenticate,
    requireRole(
      UserRole.PATIENT,
      UserRole.RECEPTIONIST,
      UserRole.DOCTOR,
      UserRole.NURSE,
      UserRole.HOSPITAL_ADMIN
    ),
    validateParams(uuidParamSchema),
    validateBody(updateAppointmentStatusSchema),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const user = req.user!;
        const { id } = req.params as { id: string };
        const body = req.body as z.infer<typeof updateAppointmentStatusSchema>;

        const existing = await ctx.prisma.appointment.findUnique({ where: { id } });
        if (!existing) {
          throw new AppError(404, "APPOINTMENT_NOT_FOUND", "Appointment not found");
        }

        if (user.role === UserRole.PATIENT) {
          if (existing.patientId !== user.patientProfileId) {
            throw new AppError(403, "IDOR_FORBIDDEN", "Patients may only modify their own appointments");
          }
          if (body.status !== AppointmentStatus.CANCELLED) {
            throw new AppError(403, "FORBIDDEN", "Patients may only cancel appointments");
          }
        }

        if (user.role === UserRole.DOCTOR && existing.doctorId !== user.staffProfileId) {
          throw new AppError(403, "FORBIDDEN", "Doctors may only update their own assigned appointments");
        }

        const allowed = APPOINTMENT_TRANSITIONS[existing.status as AppointmentStatus] ?? [];
        if (!allowed.includes(body.status)) {
          throw new AppError(
            422,
            "INVALID_STATE_TRANSITION",
            `Cannot transition appointment from ${existing.status} to ${body.status}`
          );
        }

        const updated = await ctx.prisma.appointment.update({
          where: { id },
          data: {
            status: body.status,
            cancellationReason: body.cancellationReason ?? existing.cancellationReason,
            checkedInAt:
              body.status === AppointmentStatus.CHECKED_IN ? new Date() : existing.checkedInAt
          }
        });

        await recordAuditEvent(ctx.prisma, {
          actorId: user.userId,
          actorRole: user.role,
          action: "APPOINTMENT_STATUS_UPDATED",
          resourceType: "Appointment",
          resourceId: id,
          outcome: "SUCCESS",
          ipAddress: req.ip,
          correlationId: req.headers["x-correlation-id"] as string | undefined,
          metadata: { from: existing.status, to: body.status }
        });

        sendSuccess(req, res, updated);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    "/:id/reschedule",
    ctx.authenticate,
    requireRole(UserRole.PATIENT, UserRole.RECEPTIONIST, UserRole.HOSPITAL_ADMIN),
    validateParams(uuidParamSchema),
    validateBody(rescheduleSchema),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const user = req.user!;
        const { id } = req.params as { id: string };
        const { startAt, endAt } = req.body as z.infer<typeof rescheduleSchema>;

        const updated = await ctx.prisma.$transaction(async (tx) => {
          const existing = await tx.appointment.findUnique({ where: { id } });
          if (!existing) throw new AppError(404, "APPOINTMENT_NOT_FOUND", "Appointment not found");

          if (user.role === UserRole.PATIENT && existing.patientId !== user.patientProfileId) {
            throw new AppError(403, "IDOR_FORBIDDEN", "Patients may only reschedule their own appointments");
          }
          if (
            existing.status === AppointmentStatus.COMPLETED ||
            existing.status === AppointmentStatus.CANCELLED
          ) {
            throw new AppError(422, "CANNOT_RESCHEDULE", `Cannot reschedule ${existing.status} appointment`);
          }

          const conflict = await tx.appointment.findFirst({
            where: {
              id: { not: id },
              doctorId: existing.doctorId,
              status: { notIn: [AppointmentStatus.CANCELLED, AppointmentStatus.NO_SHOW] },
              startAt: { lt: endAt },
              endAt: { gt: startAt }
            }
          });
          if (conflict) {
            throw new AppError(409, "DOCTOR_SCHEDULE_CONFLICT", "Target slot overlaps another appointment");
          }

          return tx.appointment.update({
            where: { id },
            data: { startAt, endAt }
          });
        });

        sendSuccess(req, res, updated);
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}
