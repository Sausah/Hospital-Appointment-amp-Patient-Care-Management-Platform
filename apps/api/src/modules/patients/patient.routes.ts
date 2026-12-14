import crypto from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import { ConsentScope, UserRole } from "@medicore/shared-types";
import { paginationQuerySchema, uuidParamSchema } from "@medicore/validation";
import type { ApiContext } from "../../types/context.js";
import { type AuthenticatedRequest, requireRole } from "../../middleware/auth.js";
import { assertPatientAccess } from "../../middleware/authorizePatient.js";
import { validateBody, validateParams, validateQuery } from "../../middleware/validate.js";
import { AppError } from "../../middleware/errorHandler.js";
import { sendPaginated, sendSuccess } from "../../lib/response.js";
import { recordAuditEvent } from "../audit-logs/audit.service.js";

const createPatientSchema = z.object({
  mrn: z.string().trim().min(4).max(32).optional(),
  firstName: z.string().trim().min(1).max(80),
  lastName: z.string().trim().min(1).max(80),
  dateOfBirth: z.coerce.date().max(new Date()),
  gender: z.enum(["FEMALE", "MALE", "NON_BINARY", "OTHER", "PREFER_NOT_TO_SAY"]),
  phone: z.string().trim().min(7).max(24),
  email: z.string().trim().email().max(255).optional(),
  address: z.string().trim().min(3).max(255),
  bloodGroup: z.enum(["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-", "UNKNOWN"]).default("UNKNOWN"),
  emergencyContactName: z.string().trim().min(1).max(120),
  emergencyContactPhone: z.string().trim().min(7).max(24)
});

const updatePatientSchema = createPatientSchema.omit({ mrn: true }).partial();

export function createPatientRouter(ctx: ApiContext): Router {
  const router = Router();

  router.post(
    "/",
    ctx.authenticate,
    requireRole(UserRole.RECEPTIONIST, UserRole.HOSPITAL_ADMIN),
    validateBody(createPatientSchema),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const body = req.body as z.infer<typeof createPatientSchema>;
        const mrn = body.mrn ?? `SYN-MRN-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;
        const duplicate = await ctx.prisma.patient.findUnique({ where: { mrn } });
        if (duplicate) {
          throw new AppError(409, "MRN_ALREADY_EXISTS", "Patient MRN already exists");
        }

        const patient = await ctx.prisma.patient.create({
          data: {
            mrn,
            firstName: body.firstName,
            lastName: body.lastName,
            dateOfBirth: body.dateOfBirth,
            gender: body.gender,
            phone: body.phone,
            email: body.email ?? null,
            address: body.address,
            bloodGroup: body.bloodGroup,
            emergencyContactName: body.emergencyContactName,
            emergencyContactPhone: body.emergencyContactPhone,
            isSynthetic: true
          }
        });

        await recordAuditEvent(ctx.prisma, {
          actorId: req.user!.userId,
          actorRole: req.user!.role,
          action: "PATIENT_REGISTERED",
          resourceType: "Patient",
          resourceId: patient.id,
          outcome: "SUCCESS",
          ipAddress: req.ip,
          correlationId: req.headers["x-correlation-id"] as string | undefined,
          metadata: { mrn }
        });

        sendSuccess(req, res, patient, 201);
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    "/",
    ctx.authenticate,
    requireRole(
      UserRole.RECEPTIONIST,
      UserRole.DOCTOR,
      UserRole.NURSE,
      UserRole.BILLING_OFFICER,
      UserRole.HOSPITAL_ADMIN
    ),
    validateQuery(paginationQuerySchema),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const user = req.user!;
        const { page, limit, search } = req.query as unknown as z.infer<typeof paginationQuerySchema>;
        const searchFilter = search
          ? {
              OR: [
                { firstName: { contains: search, mode: "insensitive" as const } },
                { lastName: { contains: search, mode: "insensitive" as const } },
                { mrn: { contains: search, mode: "insensitive" as const } }
              ]
            }
          : {};

        const relationshipFilter =
          user.role === UserRole.DOCTOR && user.staffProfileId
            ? { appointments: { some: { doctorId: user.staffProfileId } } }
            : {};

        const where = { ...searchFilter, ...relationshipFilter };

        const [rows, total] = await Promise.all([
          ctx.prisma.patient.findMany({
            where,
            orderBy: { createdAt: "desc" },
            skip: (page - 1) * limit,
            take: limit
          }),
          ctx.prisma.patient.count({ where })
        ]);
        sendPaginated(req, res, rows, { page, limit, total });
      } catch (err) {
        next(err);
      }
    }
  );

  router.get("/:id", ctx.authenticate, validateParams(uuidParamSchema), async (req: AuthenticatedRequest, res, next) => {
    try {
      const { id } = req.params as { id: string };
      await assertPatientAccess({
        prisma: ctx.prisma,
        user: req.user!,
        patientId: id,
        consentScope: ConsentScope.CLINICAL_READ,
        allowBillingOfficer: true,
        allowReceptionist: true,
        allowAdminRead: true
      });
      const patient = await ctx.prisma.patient.findUnique({ where: { id } });
      if (!patient) {
        throw new AppError(404, "PATIENT_NOT_FOUND", "Patient not found");
      }
      sendSuccess(req, res, patient);
    } catch (err) {
      next(err);
    }
  });

  router.patch(
    "/:id",
    ctx.authenticate,
    requireRole(UserRole.PATIENT, UserRole.RECEPTIONIST, UserRole.HOSPITAL_ADMIN),
    validateParams(uuidParamSchema),
    validateBody(updatePatientSchema),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const user = req.user!;
        const { id } = req.params as { id: string };
        if (user.role === UserRole.PATIENT && user.patientProfileId !== id) {
          throw new AppError(403, "IDOR_FORBIDDEN", "Patients may only update their own profile");
        }
        const existing = await ctx.prisma.patient.findUnique({ where: { id } });
        if (!existing) {
          throw new AppError(404, "PATIENT_NOT_FOUND", "Patient not found");
        }
        const updated = await ctx.prisma.patient.update({ where: { id }, data: req.body });
        await recordAuditEvent(ctx.prisma, {
          actorId: user.userId,
          actorRole: user.role,
          action: "PATIENT_UPDATED",
          resourceType: "Patient",
          resourceId: id,
          outcome: "SUCCESS",
          ipAddress: req.ip,
          correlationId: req.headers["x-correlation-id"] as string | undefined
        });
        sendSuccess(req, res, updated);
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}
