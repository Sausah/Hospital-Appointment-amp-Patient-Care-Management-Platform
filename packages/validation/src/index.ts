import { z } from "zod";
import {
  AppointmentStatus,
  ConsentScope,
  IncidentCategory,
  IncidentSeverity,
  IncidentStatus,
  LabOrderStatus,
  LabPriority,
  PaymentMethod,
  PrescriptionStatus,
  UserRole
} from "@medicore/shared-types";

export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().max(120).optional()
});

export const uuidParamSchema = z.object({
  id: z.string().uuid()
});

export const loginSchema = z.object({
  email: z.string().trim().email().max(255),
  password: z.string().min(8).max(128)
});

export const registerPatientAccountSchema = z.object({
  email: z.string().trim().email().max(255),
  password: z
    .string()
    .min(10)
    .max(128)
    .regex(/[A-Z]/, "Password must contain at least one uppercase letter")
    .regex(/[a-z]/, "Password must contain at least one lowercase letter")
    .regex(/[0-9]/, "Password must contain at least one number")
    .regex(/[^A-Za-z0-9]/, "Password must contain at least one special character"),
  firstName: z.string().trim().min(1).max(80),
  lastName: z.string().trim().min(1).max(80),
  dateOfBirth: z.coerce.date().max(new Date()),
  gender: z.enum(["FEMALE", "MALE", "NON_BINARY", "OTHER", "PREFER_NOT_TO_SAY"]),
  phone: z.string().trim().min(7).max(24),
  address: z.string().trim().min(3).max(255),
  emergencyContactName: z.string().trim().min(1).max(120),
  emergencyContactPhone: z.string().trim().min(7).max(24),
  bloodGroup: z.enum(["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-", "UNKNOWN"]).default("UNKNOWN")
});

export const createDepartmentSchema = z.object({
  code: z.string().trim().min(2).max(20).toUpperCase(),
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().max(500).optional(),
  floor: z.string().trim().max(40).optional()
});

export const createStaffSchema = z.object({
  email: z.string().trim().email().max(255),
  password: z.string().min(10).max(128),
  role: z.nativeEnum(UserRole).refine((r) => r !== UserRole.PATIENT, {
    message: "Staff role cannot be PATIENT"
  }),
  firstName: z.string().trim().min(1).max(80),
  lastName: z.string().trim().min(1).max(80),
  departmentId: z.string().uuid(),
  specialty: z.string().trim().max(120).optional(),
  licenseNumber: z.string().trim().max(64).optional(),
  phone: z.string().trim().min(7).max(24)
});

export const createDoctorScheduleSchema = z.object({
  doctorId: z.string().uuid(),
  departmentId: z.string().uuid(),
  dayOfWeek: z.number().int().min(0).max(6),
  startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM 24h format"),
  endTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM 24h format"),
  slotMinutes: z.number().int().min(10).max(120).default(30),
  isBlocked: z.boolean().default(false)
});

export const createAppointmentSchema = z
  .object({
    patientId: z.string().uuid().optional(),
    doctorId: z.string().uuid(),
    departmentId: z.string().uuid(),
    startAt: z.coerce.date(),
    endAt: z.coerce.date(),
    reason: z.string().trim().min(3).max(500)
  })
  .refine((d) => d.endAt > d.startAt, {
    message: "endAt must be strictly after startAt",
    path: ["endAt"]
  });

export const updateAppointmentStatusSchema = z.object({
  status: z.nativeEnum(AppointmentStatus),
  cancellationReason: z.string().trim().max(300).optional()
});

export const createEncounterSchema = z.object({
  appointmentId: z.string().uuid(),
  chiefComplaint: z.string().trim().min(3).max(1000),
  clinicalNotes: z.string().trim().max(5000).optional()
});

export const triageVitalsSchema = z.object({
  temperatureC: z.number().min(30).max(45).optional(),
  heartRateBpm: z.number().int().min(20).max(250).optional(),
  systolicBp: z.number().int().min(50).max(260).optional(),
  diastolicBp: z.number().int().min(30).max(180).optional(),
  oxygenSaturationPct: z.number().min(50).max(100).optional(),
  respiratoryRate: z.number().int().min(5).max(60).optional(),
  triageNotes: z.string().trim().max(1000).optional()
});

export const createDiagnosisSchema = z.object({
  icd10Code: z.string().trim().min(3).max(16).toUpperCase(),
  description: z.string().trim().min(3).max(500),
  isPrimary: z.boolean().default(false)
});

export const createPrescriptionSchema = z.object({
  medicationName: z.string().trim().min(2).max(200),
  dosage: z.string().trim().min(1).max(100),
  frequency: z.string().trim().min(1).max(100),
  durationDays: z.number().int().min(1).max(365),
  instructions: z.string().trim().max(500).optional()
});

export const updatePrescriptionStatusSchema = z.object({
  status: z.nativeEnum(PrescriptionStatus)
});

export const createLabOrderSchema = z.object({
  encounterId: z.string().uuid(),
  testCode: z.string().trim().min(2).max(40).toUpperCase(),
  testName: z.string().trim().min(2).max(160),
  priority: z.nativeEnum(LabPriority).default(LabPriority.ROUTINE),
  clinicalIndication: z.string().trim().max(500).optional()
});

export const updateLabOrderStatusSchema = z.object({
  status: z.nativeEnum(LabOrderStatus)
});

export const submitLabResultSchema = z.object({
  value: z.string().trim().min(1).max(120),
  unit: z.string().trim().max(40).optional(),
  referenceRange: z.string().trim().max(120).optional(),
  abnormalFlag: z.enum(["NORMAL", "LOW", "HIGH", "CRITICAL"]).default("NORMAL"),
  technicianNotes: z.string().trim().max(1000).optional()
});

export const createInvoiceSchema = z.object({
  encounterId: z.string().uuid(),
  items: z
    .array(
      z.object({
        description: z.string().trim().min(2).max(255),
        code: z.string().trim().max(40).optional(),
        quantity: z.number().int().min(1).max(1000),
        unitPriceCents: z.number().int().min(0).max(100_000_000)
      })
    )
    .min(1),
  taxRateBasisPoints: z.number().int().min(0).max(5000).default(0)
});

export const recordPaymentSchema = z.object({
  amountCents: z.number().int().min(1).max(100_000_000),
  method: z.nativeEnum(PaymentMethod),
  reference: z.string().trim().min(2).max(120)
});

export const createConsentSchema = z.object({
  patientId: z.string().uuid().optional(),
  granteeRole: z.nativeEnum(UserRole).optional(),
  granteeUserId: z.string().uuid().optional(),
  scope: z.nativeEnum(ConsentScope),
  expiresAt: z.coerce.date().optional(),
  purpose: z.string().trim().min(3).max(300)
});

export const createIncidentSchema = z.object({
  category: z.nativeEnum(IncidentCategory),
  severity: z.nativeEnum(IncidentSeverity),
  title: z.string().trim().min(4).max(160),
  description: z.string().trim().min(10).max(3000)
});

export const updateIncidentStatusSchema = z.object({
  status: z.nativeEnum(IncidentStatus),
  resolutionNotes: z.string().trim().max(2000).optional()
});

export const aiChatRequestSchema = z.object({
  conversationId: z.string().uuid().optional(),
  message: z.string().trim().min(1).max(4000),
  patientId: z.string().uuid().optional(),
  promptVersion: z.string().trim().default("v1")
});

export const aiFeedbackSchema = z.object({
  messageId: z.string().uuid(),
  rating: z.number().int().min(1).max(5),
  comment: z.string().trim().max(1000).optional()
});

export const aiApprovalDecisionSchema = z.object({
  decision: z.enum(["APPROVED", "REJECTED"]),
  comment: z.string().trim().max(500).optional()
});
