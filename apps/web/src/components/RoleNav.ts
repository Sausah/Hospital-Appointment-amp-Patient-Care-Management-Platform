import { UserRole } from "@medicore/shared-types";

export interface NavItem {
  href: string;
  label: string;
  roles: UserRole[];
}

export const ROLE_NAV_ITEMS: NavItem[] = [
  {
    href: "/dashboard",
    label: "Overview",
    roles: Object.values(UserRole)
  },
  {
    href: "/dashboard/appointments",
    label: "Appointments & Calendar",
    roles: [
      UserRole.PATIENT,
      UserRole.RECEPTIONIST,
      UserRole.DOCTOR,
      UserRole.NURSE,
      UserRole.HOSPITAL_ADMIN
    ]
  },
  {
    href: "/dashboard/patients",
    label: "Patients & Consents",
    roles: [
      UserRole.PATIENT,
      UserRole.RECEPTIONIST,
      UserRole.DOCTOR,
      UserRole.NURSE,
      UserRole.BILLING_OFFICER,
      UserRole.HOSPITAL_ADMIN
    ]
  },
  {
    href: "/dashboard/encounters",
    label: "Clinical Encounters",
    roles: [UserRole.DOCTOR, UserRole.NURSE]
  },
  {
    href: "/dashboard/lab",
    label: "Laboratory Workflow",
    roles: [UserRole.PATIENT, UserRole.DOCTOR, UserRole.LAB_TECHNICIAN, UserRole.HOSPITAL_ADMIN]
  },
  {
    href: "/dashboard/billing",
    label: "Billing & Invoices",
    roles: [UserRole.PATIENT, UserRole.BILLING_OFFICER, UserRole.HOSPITAL_ADMIN]
  },
  {
    href: "/dashboard/analytics",
    label: "Operational Analytics",
    roles: [
      UserRole.RECEPTIONIST,
      UserRole.DOCTOR,
      UserRole.NURSE,
      UserRole.LAB_TECHNICIAN,
      UserRole.BILLING_OFFICER,
      UserRole.HOSPITAL_ADMIN
    ]
  },
  {
    href: "/dashboard/audit",
    label: "Audit Logs",
    roles: [UserRole.HOSPITAL_ADMIN]
  },
  {
    href: "/dashboard/incidents",
    label: "Incidents",
    roles: Object.values(UserRole)
  },
  {
    href: "/dashboard/ai",
    label: "AI Assistant (HITL)",
    roles: Object.values(UserRole)
  }
];

export function getNavForRole(role: UserRole): NavItem[] {
  return ROLE_NAV_ITEMS.filter((item) => item.roles.includes(role));
}
