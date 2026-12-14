import Link from "next/link";
import { UserRole } from "@medicore/shared-types";

const ROLE_CARDS: Array<{ role: UserRole; label: string; scope: string }> = [
  { role: UserRole.PATIENT, label: "Patient Portal", scope: "Appointments, consents, records & billing" },
  { role: UserRole.RECEPTIONIST, label: "Reception Desk", scope: "Intake, scheduling & check-in workflows" },
  { role: UserRole.DOCTOR, label: "Physician Console", scope: "Encounters, diagnoses, prescriptions & labs" },
  { role: UserRole.NURSE, label: "Nursing Station", scope: "Triage vitals & assigned patient care" },
  { role: UserRole.LAB_TECHNICIAN, label: "Laboratory Workbench", scope: "Sample tracking, results & verification" },
  { role: UserRole.BILLING_OFFICER, label: "Revenue & Billing", scope: "Invoices, payments & claim tracking" },
  { role: UserRole.HOSPITAL_ADMIN, label: "Hospital Admin", scope: "Staff, audit logs, analytics & incidents" }
];

export default function HomePage() {
  return (
    <main className="min-h-screen bg-[#f2f7f9] text-slate-800">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#14a3b8] font-bold text-white">
              M
            </div>
            <div>
              <span className="text-lg font-bold tracking-tight text-slate-900">MediCore</span>
              <p className="text-xs text-slate-500">Clinical Operations &amp; Patient Care</p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <Link
              href="/login"
              className="rounded-full border border-[#14a3b8] px-5 py-2 text-xs font-semibold text-[#0e8496] transition hover:bg-[#e6f6f8]"
            >
              Sign In
            </Link>
            <Link
              href="/register"
              className="rounded-full bg-[#14a3b8] px-5 py-2 text-xs font-semibold text-white transition hover:bg-[#0e8496]"
            >
              Patient Sign Up
            </Link>
          </div>
        </div>
      </header>

      <section className="mx-auto max-w-6xl px-6 py-12">
        <div className="rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
          <span className="inline-block rounded-full bg-[#e6f6f8] px-3 py-1 text-xs font-semibold uppercase tracking-wide text-[#0e8496]">
            Care Coordination Platform
          </span>
          <h1 className="mt-4 text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">
            We Care About Coordinated Hospital Operations
          </h1>
          <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-600">
            Role-based clinical workspaces backed by PostgreSQL, consent-aware record access,
            immutable audit logging, FHIR R4 mock interoperability, and human-approved AI workflow
            assistance. Synthetic patient data only.
          </p>

          <div className="mt-6 flex flex-wrap gap-3">
            <Link
              href="/login"
              className="rounded-full bg-[#14a3b8] px-6 py-2.5 text-sm font-semibold text-white transition hover:bg-[#0e8496]"
            >
              Open Workspace
            </Link>
            <Link
              href="/dashboard"
              className="rounded-full border border-slate-200 bg-white px-6 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
            >
              View Role Dashboard
            </Link>
          </div>

          <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {ROLE_CARDS.map((item) => (
              <div
                key={item.role}
                className="rounded-xl border border-slate-200 bg-[#f8fbfc] p-4 transition hover:border-[#14a3b8]"
              >
                <p className="text-xs font-semibold uppercase tracking-wide text-[#0e8496]">
                  {item.role}
                </p>
                <h2 className="mt-1 text-base font-semibold text-slate-900">{item.label}</h2>
                <p className="mt-1 text-xs text-slate-600">{item.scope}</p>
              </div>
            ))}
          </div>
        </div>
      </section>
    </main>
  );
}
