export enum UserRole {
  PATIENT = "PATIENT",
  RECEPTIONIST = "RECEPTIONIST",
  DOCTOR = "DOCTOR",
  NURSE = "NURSE",
  LAB_TECHNICIAN = "LAB_TECHNICIAN",
  BILLING_OFFICER = "BILLING_OFFICER",
  HOSPITAL_ADMIN = "HOSPITAL_ADMIN"
}

export enum AppointmentStatus {
  REQUESTED = "REQUESTED",
  CONFIRMED = "CONFIRMED",
  CHECKED_IN = "CHECKED_IN",
  IN_PROGRESS = "IN_PROGRESS",
  COMPLETED = "COMPLETED",
  CANCELLED = "CANCELLED",
  NO_SHOW = "NO_SHOW"
}

export enum EncounterStatus {
  OPEN = "OPEN",
  SIGNED = "SIGNED",
  LOCKED = "LOCKED"
}

export enum PrescriptionStatus {
  DRAFT = "DRAFT",
  ISSUED = "ISSUED",
  DISPENSED = "DISPENSED",
  CANCELLED = "CANCELLED"
}

export enum LabOrderStatus {
  ORDERED = "ORDERED",
  COLLECTED = "COLLECTED",
  IN_PROGRESS = "IN_PROGRESS",
  RESULTED = "RESULTED",
  VERIFIED = "VERIFIED",
  CANCELLED = "CANCELLED"
}

export enum LabPriority {
  ROUTINE = "ROUTINE",
  URGENT = "URGENT",
  STAT = "STAT"
}

export enum InvoiceStatus {
  DRAFT = "DRAFT",
  ISSUED = "ISSUED",
  PARTIALLY_PAID = "PARTIALLY_PAID",
  PAID = "PAID",
  VOID = "VOID"
}

export enum PaymentMethod {
  CASH = "CASH",
  CARD = "CARD",
  BANK_TRANSFER = "BANK_TRANSFER",
  INSURANCE_CLAIM = "INSURANCE_CLAIM"
}

export enum ConsentScope {
  CLINICAL_READ = "CLINICAL_READ",
  LAB_READ = "LAB_READ",
  BILLING_READ = "BILLING_READ",
  AI_ASSIST = "AI_ASSIST",
  FHIR_EXPORT = "FHIR_EXPORT"
}

export enum ConsentStatus {
  GRANTED = "GRANTED",
  REVOKED = "REVOKED"
}

export enum IncidentCategory {
  CLINICAL_SAFETY = "CLINICAL_SAFETY",
  SECURITY = "SECURITY",
  DATA_PRIVACY = "DATA_PRIVACY",
  SYSTEM = "SYSTEM"
}

export enum IncidentSeverity {
  LOW = "LOW",
  MEDIUM = "MEDIUM",
  HIGH = "HIGH",
  CRITICAL = "CRITICAL"
}

export enum IncidentStatus {
  OPEN = "OPEN",
  TRIAGED = "TRIAGED",
  INVESTIGATING = "INVESTIGATING",
  CONTAINED = "CONTAINED",
  RESOLVED = "RESOLVED",
  CLOSED = "CLOSED"
}

export enum NotificationChannel {
  IN_APP = "IN_APP",
  EMAIL_SANDBOX = "EMAIL_SANDBOX",
  SMS_SANDBOX = "SMS_SANDBOX"
}

export enum AiToolApprovalStatus {
  PENDING = "PENDING",
  APPROVED = "APPROVED",
  REJECTED = "REJECTED",
  EXECUTED = "EXECUTED"
}

export interface ApiMeta {
  page?: number;
  limit?: number;
  total?: number;
  totalPages?: number;
  correlationId?: string;
}

export interface ApiSuccessResponse<T> {
  success: true;
  data: T;
  meta?: ApiMeta;
}

export interface ApiErrorDetail {
  field?: string;
  message: string;
}

export interface ApiErrorResponse {
  success: false;
  error: {
    code: string;
    message: string;
    details?: ApiErrorDetail[];
    correlationId?: string;
  };
}

export interface AuthUserPayload {
  userId: string;
  email: string;
  role: UserRole;
  staffProfileId?: string | null;
  patientProfileId?: string | null;
  departmentId?: string | null;
  jti: string;
}
