"use client";

import React from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { UserRole } from "@medicore/shared-types";
import { AppShell } from "../../components/AppShell";
import { EmptyState, ErrorState, LoadingState, StatCard, StatusBadge } from "../../components/States";
import { apiFetch } from "../../lib/api";
import { useAuth } from "../../lib/auth-context";

interface AppointmentRow {
  id: string;
  startAt: string;
  status: string;
  reason: string;
  patient?: { firstName: string; lastName: string; mrn: string };
  doctor?: { firstName: string; lastName: string };
  department?: { name: string };
}

interface NotificationRow {
  id: string;
  subject: string;
  body: string;
  status: string;
  createdAt: string;
}

const ROLE_SUMMARIES: Record<UserRole, { heading: string; subtitle: string; primaryHref: string; primaryLabel: string }> = {
  [UserRole.PATIENT]: {
    heading: "Patient Care Portal",
    subtitle: "Manage upcoming visits, consent permissions, verified lab results, and invoices.",
    primaryHref: "/dashboard/appointments",
    primaryLabel: "Book or View Appointments"
  },
  [UserRole.RECEPTIONIST]: {
    heading: "Front Desk & Intake Queue",
    subtitle: "Register synthetic patients, schedule slots, and process check-ins.",
    primaryHref: "/dashboard/appointments",
    primaryLabel: "Manage Check-Ins"
  },
  [UserRole.DOCTOR]: {
    heading: "Physician Clinical Console",
    subtitle: "Review patient queue, open encounters, sign records, and order labs.",
    primaryHref: "/dashboard/encounters",
    primaryLabel: "Open Encounters"
  },
  [UserRole.NURSE]: {
    heading: "Nursing Triage Station",
    subtitle: "Record patient triage vitals and monitor department encounters.",
    primaryHref: "/dashboard/encounters",
    primaryLabel: "Record Triage Vitals"
  },
  [UserRole.LAB_TECHNICIAN]: {
    heading: "Diagnostic Laboratory Queue",
    subtitle: "Collect specimens, enter test measurements, and verify clinical results.",
    primaryHref: "/dashboard/lab",
    primaryLabel: "Open Lab Workbench"
  },
  [UserRole.BILLING_OFFICER]: {
    heading: "Revenue & Billing Desk",
    subtitle: "Issue encounter invoices, record payments, and track aging balances.",
    primaryHref: "/dashboard/billing",
    primaryLabel: "Open Billing Console"
  },
  [UserRole.HOSPITAL_ADMIN]: {
    heading: "Hospital Operations Command",
    subtitle: "Monitor KPIs, audit logs, staff directory, incidents, and AI HITL governance.",
    primaryHref: "/dashboard/analytics",
    primaryLabel: "View Operational Analytics"
  }
};

export default function DashboardPage() {
  const { user, accessToken } = useAuth();

  const appointmentsQuery = useQuery({
    queryKey: ["dashboard-appointments", accessToken],
    enabled: Boolean(accessToken),
    queryFn: () => apiFetch<AppointmentRow[]>("/appointments?page=1&limit=5", { token: accessToken })
  });

  const notificationsQuery = useQuery({
    queryKey: ["dashboard-notifications", accessToken],
    enabled: Boolean(accessToken),
    queryFn: () => apiFetch<NotificationRow[]>("/notifications?page=1&limit=5", { token: accessToken })
  });

  const roleMeta = user ? ROLE_SUMMARIES[user.role] : ROLE_SUMMARIES[UserRole.PATIENT];

  return (
    <AppShell title="Role Workspace Overview">
      <div className="space-y-6">
        <section className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-6 sm:flex-row sm:items-center">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-[#0e8496]">{user?.role}</p>
            <h2 className="mt-1 text-xl font-bold text-slate-900">{roleMeta.heading}</h2>
            <p className="mt-1 text-sm text-slate-600">{roleMeta.subtitle}</p>
          </div>
          <Link
            href={roleMeta.primaryHref}
            className="inline-flex shrink-0 items-center justify-center rounded-full bg-[#14a3b8] px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-[#0e8496]"
          >
            {roleMeta.primaryLabel}
          </Link>
        </section>

        <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard
            label="Appointments Loaded"
            value={appointmentsQuery.data?.meta?.total ?? appointmentsQuery.data?.data.length ?? 0}
            hint="Scoped to active role"
          />
          <StatCard
            label="Unread Alerts"
            value={notificationsQuery.data?.data.filter((n) => n.status !== "READ").length ?? 0}
            hint="In-app & sandbox queue"
          />
          <StatCard label="AI Safety Mode" value="HITL Active" hint="No autonomous Dx/Rx" />
          <StatCard label="Audit Policy" value="Immutable" hint="All clinical reads logged" />
        </section>

        <div className="grid gap-6 lg:grid-cols-2">
          <section className="rounded-2xl border border-slate-200 bg-white p-5">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900">Recent Appointments</h3>
              <Link href="/dashboard/appointments" className="text-xs font-semibold text-[#0e8496] hover:underline">
                View all
              </Link>
            </div>
            {appointmentsQuery.isLoading ? (
              <LoadingState label="Fetching appointments..." />
            ) : appointmentsQuery.isError ? (
              <ErrorState message="Could not load appointments from API." />
            ) : !appointmentsQuery.data?.data.length ? (
              <EmptyState title="No appointments found" description="Scheduled visits will appear here." />
            ) : (
              <ul className="divide-y divide-slate-100">
                {appointmentsQuery.data.data.map((appt) => (
                  <li key={appt.id} className="flex items-center justify-between py-3 text-sm">
                    <div>
                      <p className="font-medium text-slate-900">
                        {appt.patient ? `${appt.patient.firstName} ${appt.patient.lastName}` : appt.reason}
                      </p>
                      <p className="text-xs text-slate-500">
                        {new Date(appt.startAt).toLocaleString()} · {appt.department?.name ?? "Department"}
                      </p>
                    </div>
                    <StatusBadge status={appt.status} />
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-5">
            <h3 className="mb-4 text-base font-semibold text-slate-900">Recent Notifications</h3>
            {notificationsQuery.isLoading ? (
              <LoadingState label="Loading notifications..." />
            ) : notificationsQuery.isError ? (
              <ErrorState message="Could not load notifications." />
            ) : !notificationsQuery.data?.data.length ? (
              <EmptyState title="No notifications" description="Appointment and lab alerts will show here." />
            ) : (
              <ul className="divide-y divide-slate-100">
                {notificationsQuery.data.data.map((n) => (
                  <li key={n.id} className="py-3 text-sm">
                    <div className="flex items-center justify-between">
                      <p className="font-medium text-slate-900">{n.subject}</p>
                      <StatusBadge status={n.status} />
                    </div>
                    <p className="mt-1 text-xs text-slate-600">{n.body}</p>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </AppShell>
  );
}
