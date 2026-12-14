import argon2 from "argon2";
import { PrismaClient, UserRole, Gender, ConsentScope, ConsentStatus, AppointmentStatus, LabPriority } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  const defaultSeedPassword = process.env.SEED_USER_PASSWORD ?? "MediCore#Synthetic2026!";
  const passwordHash = await argon2.hash(defaultSeedPassword, { type: argon2.argon2id });

  const departments = [
    { code: "CARD", name: "Cardiology", description: "Heart and vascular care (synthetic)", floor: "3F" },
    { code: "GENMED", name: "General Medicine", description: "Primary and internal care (synthetic)", floor: "2F" },
    { code: "DIAGLAB", name: "Diagnostic Laboratory", description: "Clinical pathology & bloodwork (synthetic)", floor: "1F" },
    { code: "ADMIN", name: "Hospital Operations", description: "Billing, reception & administration", floor: "1F" }
  ];

  const deptMap = new Map<string, string>();
  for (const dept of departments) {
    const upserted = await prisma.department.upsert({
      where: { code: dept.code },
      update: { name: dept.name, description: dept.description, floor: dept.floor },
      create: dept
    });
    deptMap.set(dept.code, upserted.id);
  }

  const staffDefinitions = [
    {
      email: "admin@medicore.synthetic",
      role: UserRole.HOSPITAL_ADMIN,
      deptCode: "ADMIN",
      employeeCode: "EMP-ADM-001",
      firstName: "Elena",
      lastName: "Vance",
      specialty: "Healthcare Administration",
      phone: "+1-555-0101"
    },
    {
      email: "reception@medicore.synthetic",
      role: UserRole.RECEPTIONIST,
      deptCode: "ADMIN",
      employeeCode: "EMP-REC-001",
      firstName: "Marcus",
      lastName: "Chen",
      specialty: "Front Desk Intake",
      phone: "+1-555-0102"
    },
    {
      email: "doctor.cardio@medicore.synthetic",
      role: UserRole.DOCTOR,
      deptCode: "CARD",
      employeeCode: "EMP-DOC-001",
      firstName: "Priya",
      lastName: "Nair",
      specialty: "Cardiology",
      licenseNumber: "SYN-MD-1001",
      phone: "+1-555-0103"
    },
    {
      email: "nurse.cardio@medicore.synthetic",
      role: UserRole.NURSE,
      deptCode: "CARD",
      employeeCode: "EMP-NUR-001",
      firstName: "Hannah",
      lastName: "Brooks",
      specialty: "Cardiac Triage Nursing",
      licenseNumber: "SYN-RN-2001",
      phone: "+1-555-0104"
    },
    {
      email: "labtech@medicore.synthetic",
      role: UserRole.LAB_TECHNICIAN,
      deptCode: "DIAGLAB",
      employeeCode: "EMP-LAB-001",
      firstName: "Devon",
      lastName: "Patel",
      specialty: "Clinical Hematology",
      licenseNumber: "SYN-LT-3001",
      phone: "+1-555-0105"
    },
    {
      email: "billing@medicore.synthetic",
      role: UserRole.BILLING_OFFICER,
      deptCode: "ADMIN",
      employeeCode: "EMP-BIL-001",
      firstName: "Sophia",
      lastName: "Reyes",
      specialty: "Revenue Cycle",
      phone: "+1-555-0106"
    }
  ];

  const staffIds = new Map<string, string>();
  for (const s of staffDefinitions) {
    const user = await prisma.user.upsert({
      where: { email: s.email },
      update: { role: s.role, isActive: true },
      create: {
        email: s.email,
        passwordHash,
        role: s.role,
        isActive: true
      }
    });

    const profile = await prisma.staffProfile.upsert({
      where: { userId: user.id },
      update: {
        departmentId: deptMap.get(s.deptCode)!,
        firstName: s.firstName,
        lastName: s.lastName,
        specialty: s.specialty,
        licenseNumber: s.licenseNumber,
        phone: s.phone
      },
      create: {
        userId: user.id,
        departmentId: deptMap.get(s.deptCode)!,
        employeeCode: s.employeeCode,
        firstName: s.firstName,
        lastName: s.lastName,
        specialty: s.specialty,
        licenseNumber: s.licenseNumber,
        phone: s.phone
      }
    });
    staffIds.set(s.email, profile.id);
  }

  const doctorId = staffIds.get("doctor.cardio@medicore.synthetic")!;
  const cardioDeptId = deptMap.get("CARD")!;

  for (const dayOfWeek of [1, 2, 3, 4, 5]) {
    const existing = await prisma.doctorSchedule.findFirst({
      where: { doctorId, dayOfWeek }
    });
    if (!existing) {
      await prisma.doctorSchedule.create({
        data: {
          doctorId,
          departmentId: cardioDeptId,
          dayOfWeek,
          startTime: "09:00",
          endTime: "17:00",
          slotMinutes: 30,
          isBlocked: false
        }
      });
    }
  }

  const patientUser = await prisma.user.upsert({
    where: { email: "patient.alex@medicore.synthetic" },
    update: { role: UserRole.PATIENT, isActive: true },
    create: {
      email: "patient.alex@medicore.synthetic",
      passwordHash,
      role: UserRole.PATIENT,
      isActive: true
    }
  });

  const patient = await prisma.patient.upsert({
    where: { mrn: "SYN-MRN-0001" },
    update: {},
    create: {
      userId: patientUser.id,
      mrn: "SYN-MRN-0001",
      firstName: "Alex",
      lastName: "Mercer",
      dateOfBirth: new Date("1988-05-14T00:00:00.000Z"),
      gender: Gender.NON_BINARY,
      phone: "+1-555-0199",
      email: "patient.alex@medicore.synthetic",
      address: "100 Synthetic Care Way, Testville, NY 10001",
      bloodGroup: "O+",
      emergencyContactName: "Jordan Mercer",
      emergencyContactPhone: "+1-555-0198",
      isSynthetic: true
    }
  });

  const existingConsent = await prisma.consent.findFirst({
    where: { patientId: patient.id, scope: ConsentScope.CLINICAL_READ }
  });
  if (!existingConsent) {
    await prisma.consent.createMany({
      data: [
        {
          patientId: patient.id,
          granteeRole: UserRole.DOCTOR,
          scope: ConsentScope.CLINICAL_READ,
          status: ConsentStatus.GRANTED,
          purpose: "Synthetic cardiology follow-up care"
        },
        {
          patientId: patient.id,
          granteeRole: UserRole.DOCTOR,
          scope: ConsentScope.AI_ASSIST,
          status: ConsentStatus.GRANTED,
          purpose: "Authorized administrative & record summarization"
        }
      ]
    });
  }

  const existingAppt = await prisma.appointment.findFirst({
    where: { patientId: patient.id, doctorId }
  });
  if (!existingAppt) {
    const startAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
    startAt.setUTCHours(10, 0, 0, 0);
    const endAt = new Date(startAt.getTime() + 30 * 60 * 1000);

    await prisma.appointment.create({
      data: {
        patientId: patient.id,
        doctorId,
        departmentId: cardioDeptId,
        startAt,
        endAt,
        status: AppointmentStatus.CONFIRMED,
        reason: "Routine synthetic annual checkup"
      }
    });
  }

  const existingDoc = await prisma.knowledgeDocument.findFirst({
    where: { title: "MediCore Appointment & Triage SOP (Synthetic)" }
  });
  if (!existingDoc) {
    await prisma.knowledgeDocument.create({
      data: {
        title: "MediCore Appointment & Triage SOP (Synthetic)",
        source: "internal-sop-v1",
        accessRoles: [
          UserRole.DOCTOR,
          UserRole.NURSE,
          UserRole.RECEPTIONIST,
          UserRole.HOSPITAL_ADMIN
        ],
        departmentId: cardioDeptId,
        embeddings: {
          create: [
            {
              chunkIndex: 0,
              content:
                "All patient check-ins must be confirmed at reception before nurse triage vitals are recorded. AI assistants may summarize existing records only with active AI_ASSIST consent and must never issue medical diagnoses.",
              metadata: { category: "SOP", priority: LabPriority.ROUTINE }
            }
          ]
        }
      }
    });
  }

  console.warn("MediCore synthetic seed complete.");
}

main()
  .catch((err) => {
    console.error("Seed failed:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
