import { ConsentScope, ConsentStatus, UserRole, type AuthUserPayload } from "@medicore/shared-types";
import type { PrismaClient } from "@prisma/client";
import { AppError } from "./errorHandler.js";

export interface PatientAccessOptions {
  prisma: PrismaClient;
  user: AuthUserPayload;
  patientId: string;
  consentScope: ConsentScope;
  requireCareRelationship?: boolean;
  allowBillingOfficer?: boolean;
  allowReceptionist?: boolean;
  allowAdminRead?: boolean;
}

export async function assertPatientAccess(opts: PatientAccessOptions): Promise<void> {
  const {
    prisma,
    user,
    patientId,
    consentScope,
    requireCareRelationship = true,
    allowBillingOfficer = false,
    allowReceptionist = false,
    allowAdminRead = false
  } = opts;

  if (user.role === UserRole.PATIENT) {
    if (user.patientProfileId !== patientId) {
      throw new AppError(403, "IDOR_FORBIDDEN", "Patients may only access their own records");
    }
    return;
  }

  if (user.role === UserRole.HOSPITAL_ADMIN) {
    if (allowAdminRead) return;
    const consent = await findActiveConsent(prisma, patientId, consentScope, user);
    if (!consent) {
      throw new AppError(
        403,
        "CONSENT_REQUIRED",
        `Active ${consentScope} consent is required to access clinical patient data`
      );
    }
    return;
  }

  if (user.role === UserRole.BILLING_OFFICER) {
    if (!allowBillingOfficer) {
      throw new AppError(403, "FORBIDDEN", "Billing officers cannot access clinical records");
    }
    return;
  }

  if (user.role === UserRole.RECEPTIONIST) {
    if (!allowReceptionist) {
      throw new AppError(403, "FORBIDDEN", "Receptionists cannot access clinical records");
    }
    return;
  }

  if (user.role === UserRole.LAB_TECHNICIAN) {
    if (consentScope !== ConsentScope.LAB_READ) {
      throw new AppError(403, "FORBIDDEN", "Lab technicians may only access laboratory-scoped records");
    }
    if (requireCareRelationship && user.staffProfileId) {
      const labOrder = await prisma.labOrder.findFirst({
        where: { patientId }
      });
      if (!labOrder) {
        throw new AppError(403, "RELATIONSHIP_REQUIRED", "No laboratory order relationship with patient");
      }
    }
    return;
  }

  if (user.role === UserRole.DOCTOR || user.role === UserRole.NURSE) {
    if (requireCareRelationship && user.staffProfileId) {
      const hasAppointment = await prisma.appointment.findFirst({
        where:
          user.role === UserRole.DOCTOR
            ? { patientId, doctorId: user.staffProfileId }
            : { patientId, departmentId: user.departmentId ?? undefined }
      });
      const hasEncounter = await prisma.clinicalEncounter.findFirst({
        where:
          user.role === UserRole.DOCTOR
            ? { patientId, doctorId: user.staffProfileId }
            : { patientId, nurseId: user.staffProfileId }
      });
      if (!hasAppointment && !hasEncounter) {
        throw new AppError(403, "RELATIONSHIP_REQUIRED", "No active care relationship with patient");
      }
    }

    const consent = await findActiveConsent(prisma, patientId, consentScope, user);
    if (!consent) {
      throw new AppError(
        403,
        "CONSENT_REQUIRED",
        `Patient has not granted active ${consentScope} consent`
      );
    }
    return;
  }

  throw new AppError(403, "FORBIDDEN", "Role not permitted to access patient records");
}

export async function findActiveConsent(
  prisma: PrismaClient,
  patientId: string,
  scope: ConsentScope,
  user: AuthUserPayload
) {
  const now = new Date();
  return prisma.consent.findFirst({
    where: {
      patientId,
      scope,
      status: ConsentStatus.GRANTED,
      OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
      AND: [
        {
          OR: [
            { granteeUserId: user.userId },
            { granteeRole: user.role },
            { AND: [{ granteeUserId: null }, { granteeRole: null }] }
          ]
        }
      ]
    }
  });
}
