import { Router } from "express";
import { z } from "zod";
import { AppointmentStatus, UserRole } from "@medicore/shared-types";
import { createDoctorScheduleSchema, uuidParamSchema } from "@medicore/validation";
import type { ApiContext } from "../../types/context.js";
import { type AuthenticatedRequest, requireRole } from "../../middleware/auth.js";
import { validateBody, validateParams, validateQuery } from "../../middleware/validate.js";
import { AppError } from "../../middleware/errorHandler.js";
import { sendSuccess } from "../../lib/response.js";

const doctorIdParam = z.object({ doctorId: z.string().uuid() });
const slotsQuerySchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD date format")
});
const updateScheduleSchema = z.object({
  startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(),
  endTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(),
  slotMinutes: z.number().int().min(10).max(120).optional(),
  isBlocked: z.boolean().optional()
});

function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
}

export function createScheduleRouter(ctx: ApiContext): Router {
  const router = Router();

  router.post(
    "/",
    ctx.authenticate,
    requireRole(UserRole.DOCTOR, UserRole.RECEPTIONIST, UserRole.HOSPITAL_ADMIN),
    validateBody(createDoctorScheduleSchema),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const user = req.user!;
        const body = req.body as z.infer<typeof createDoctorScheduleSchema>;
        if (user.role === UserRole.DOCTOR && user.staffProfileId !== body.doctorId) {
          throw new AppError(403, "FORBIDDEN", "Doctors may only configure their own schedules");
        }
        if (toMinutes(body.endTime) <= toMinutes(body.startTime)) {
          throw new AppError(400, "INVALID_SCHEDULE_WINDOW", "endTime must be after startTime");
        }
        const schedule = await ctx.prisma.doctorSchedule.create({ data: body });
        sendSuccess(req, res, schedule, 201);
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    "/doctor/:doctorId",
    ctx.authenticate,
    validateParams(doctorIdParam),
    async (req, res, next) => {
      try {
        const { doctorId } = req.params as { doctorId: string };
        const schedules = await ctx.prisma.doctorSchedule.findMany({
          where: { doctorId },
          orderBy: [{ dayOfWeek: "asc" }, { startTime: "asc" }]
        });
        sendSuccess(req, res, schedules);
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    "/doctor/:doctorId/available-slots",
    ctx.authenticate,
    validateParams(doctorIdParam),
    validateQuery(slotsQuerySchema),
    async (req, res, next) => {
      try {
        const { doctorId } = req.params as { doctorId: string };
        const { date } = req.query as unknown as z.infer<typeof slotsQuerySchema>;
        const dayStart = new Date(`${date}T00:00:00.000Z`);
        const dayEnd = new Date(`${date}T23:59:59.999Z`);
        const dayOfWeek = dayStart.getUTCDay();

        const [schedules, booked] = await Promise.all([
          ctx.prisma.doctorSchedule.findMany({
            where: { doctorId, dayOfWeek, isBlocked: false }
          }),
          ctx.prisma.appointment.findMany({
            where: {
              doctorId,
              startAt: { gte: dayStart, lte: dayEnd },
              status: { notIn: [AppointmentStatus.CANCELLED, AppointmentStatus.NO_SHOW] }
            }
          })
        ]);

        const slots: Array<{ startAt: string; endAt: string }> = [];
        for (const sched of schedules) {
          const startMin = toMinutes(sched.startTime);
          const endMin = toMinutes(sched.endTime);
          for (let cursor = startMin; cursor + sched.slotMinutes <= endMin; cursor += sched.slotMinutes) {
            const slotStart = new Date(dayStart.getTime() + cursor * 60_000);
            const slotEnd = new Date(slotStart.getTime() + sched.slotMinutes * 60_000);
            const overlaps = booked.some((appt) => appt.startAt < slotEnd && appt.endAt > slotStart);
            if (!overlaps) {
              slots.push({ startAt: slotStart.toISOString(), endAt: slotEnd.toISOString() });
            }
          }
        }

        sendSuccess(req, res, { doctorId, date, slots });
      } catch (err) {
        next(err);
      }
    }
  );

  router.patch(
    "/:id",
    ctx.authenticate,
    requireRole(UserRole.DOCTOR, UserRole.RECEPTIONIST, UserRole.HOSPITAL_ADMIN),
    validateParams(uuidParamSchema),
    validateBody(updateScheduleSchema),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const user = req.user!;
        const { id } = req.params as { id: string };
        const existing = await ctx.prisma.doctorSchedule.findUnique({ where: { id } });
        if (!existing) {
          throw new AppError(404, "SCHEDULE_NOT_FOUND", "Doctor schedule not found");
        }
        if (user.role === UserRole.DOCTOR && user.staffProfileId !== existing.doctorId) {
          throw new AppError(403, "FORBIDDEN", "Doctors may only edit their own schedules");
        }
        const updated = await ctx.prisma.doctorSchedule.update({ where: { id }, data: req.body });
        sendSuccess(req, res, updated);
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}
