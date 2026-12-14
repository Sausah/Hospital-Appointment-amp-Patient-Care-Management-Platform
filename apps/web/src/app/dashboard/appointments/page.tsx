"use client";

import React, { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { AppointmentStatus, UserRole } from "@medicore/shared-types";
import { AppShell } from "../../../components/AppShell";
import {
  EmptyState,
  ErrorState,
  LoadingState,
  StatusBadge,
  SuccessBanner
} from "../../../components/States";
import { apiFetch, ApiClientError } from "../../../lib/api";
import { useAuth } from "../../../lib/auth-context";

const bookingFormSchema = z.object({
  patientId: z.string().uuid("Valid patient UUID required").optional().or(z.literal("")),
  doctorId: z.string().uuid("Select a doctor"),
  departmentId: z.string().uuid("Select a department"),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Select a valid date"),
  startTime: z.string().regex(/^\d{2}:\d{2}$/, "Select start time"),
  reason: z.string().trim().min(3, "Reason must be at least 3 characters")
});

type BookingFormValues = z.infer<typeof bookingFormSchema>;

interface AppointmentItem {
  id: string;
  startAt: string;
  endAt: string;
  status: AppointmentStatus;
  reason: string;
  patient?: { id: string; mrn: string; firstName: string; lastName: string };
  doctor?: { id: string; firstName: string; lastName: string };
  department?: { id: string; name: string };
}

interface StaffItem {
  id: string;
  firstName: string;
  lastName: string;
  departmentId: string;
  user: { role: UserRole };
}

interface DepartmentItem {
  id: string;
  name: string;
  code: string;
}

export default function AppointmentsPage() {
  const { user, accessToken } = useAuth();
  const qc = useQueryClient();
  const [statusFeedback, setStatusFeedback] = useState<string | null>(null);
  const [errorFeedback, setErrorFeedback] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<"calendar" | "table">("calendar");

  const appointmentsQuery = useQuery({
    queryKey: ["appointments", accessToken],
    enabled: Boolean(accessToken),
    queryFn: () => apiFetch<AppointmentItem[]>("/appointments?page=1&limit=50", { token: accessToken })
  });

  const staffQuery = useQuery({
    queryKey: ["staff-doctors", accessToken],
    enabled: Boolean(accessToken),
    queryFn: () => apiFetch<StaffItem[]>("/staff?page=1&limit=50", { token: accessToken })
  });

  const departmentsQuery = useQuery({
    queryKey: ["departments", accessToken],
    enabled: Boolean(accessToken),
    queryFn: () => apiFetch<DepartmentItem[]>("/departments?page=1&limit=50", { token: accessToken })
  });

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting }
  } = useForm<BookingFormValues>({
    resolver: zodResolver(bookingFormSchema),
    defaultValues: {
      date: new Date().toISOString().slice(0, 10),
      startTime: "10:00"
    }
  });

  const createMutation = useMutation({
    mutationFn: (values: BookingFormValues) => {
      const startAt = new Date(`${values.date}T${values.startTime}:00.000Z`);
      const endAt = new Date(startAt.getTime() + 30 * 60 * 1000);
      return apiFetch("/appointments", {
        method: "POST",
        token: accessToken,
        body: JSON.stringify({
          patientId: values.patientId || undefined,
          doctorId: values.doctorId,
          departmentId: values.departmentId,
          startAt: startAt.toISOString(),
          endAt: endAt.toISOString(),
          reason: values.reason
        })
      });
    },
    onSuccess: () => {
      setErrorFeedback(null);
      setStatusFeedback("Appointment scheduled successfully.");
      reset();
      void qc.invalidateQueries({ queryKey: ["appointments"] });
    },
    onError: (err) => {
      setStatusFeedback(null);
      setErrorFeedback(err instanceof ApiClientError ? err.message : "Booking failed.");
    }
  });

  const transitionMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: AppointmentStatus }) =>
      apiFetch(`/appointments/${id}/status`, {
        method: "PATCH",
        token: accessToken,
        body: JSON.stringify({ status })
      }),
    onSuccess: () => {
      setErrorFeedback(null);
      setStatusFeedback("Appointment status updated.");
      void qc.invalidateQueries({ queryKey: ["appointments"] });
    },
    onError: (err) => {
      setErrorFeedback(err instanceof ApiClientError ? err.message : "Status update failed.");
    }
  });

  const doctors = useMemo(
    () => (staffQuery.data?.data ?? []).filter((s) => s.user.role === UserRole.DOCTOR),
    [staffQuery.data]
  );

  const groupedByDate = useMemo(() => {
    const map = new Map<string, AppointmentItem[]>();
    for (const appt of appointmentsQuery.data?.data ?? []) {
      const day = appt.startAt.slice(0, 10);
      const list = map.get(day) ?? [];
      list.push(appt);
      map.set(day, list);
    }
    return Array.from(map.entries()).sort(([a], [b]) => a.localeCompare(b));
  }, [appointmentsQuery.data]);

  const canBook =
    user?.role === UserRole.PATIENT ||
    user?.role === UserRole.RECEPTIONIST ||
    user?.role === UserRole.HOSPITAL_ADMIN;

  return (
    <AppShell title="Appointments & Calendar">
      <div className="space-y-6">
        {statusFeedback ? <SuccessBanner message={statusFeedback} /> : null}
        {errorFeedback ? <ErrorState message={errorFeedback} /> : null}

        {canBook ? (
          <section className="rounded-2xl border border-slate-200 bg-white p-6">
            <h2 className="text-base font-semibold text-slate-900">Schedule Appointment</h2>
            <form
              onSubmit={handleSubmit((vals) => createMutation.mutate(vals))}
              noValidate
              className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
            >
              {user?.role !== UserRole.PATIENT ? (
                <div>
                  <label htmlFor="patientId" className="block text-xs font-semibold text-slate-700">
                    Patient UUID
                  </label>
                  <input
                    id="patientId"
                    {...register("patientId")}
                    placeholder="Paste synthetic patient UUID"
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                  {errors.patientId ? (
                    <p role="alert" className="mt-1 text-xs text-rose-600">{errors.patientId.message}</p>
                  ) : null}
                </div>
              ) : null}

              <div>
                <label htmlFor="departmentId" className="block text-xs font-semibold text-slate-700">
                  Department
                </label>
                <select
                  id="departmentId"
                  {...register("departmentId")}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="">Select department</option>
                  {(departmentsQuery.data?.data ?? []).map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name} ({d.code})
                    </option>
                  ))}
                </select>
                {errors.departmentId ? (
                  <p role="alert" className="mt-1 text-xs text-rose-600">{errors.departmentId.message}</p>
                ) : null}
              </div>

              <div>
                <label htmlFor="doctorId" className="block text-xs font-semibold text-slate-700">
                  Doctor
                </label>
                <select
                  id="doctorId"
                  {...register("doctorId")}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="">Select doctor</option>
                  {doctors.map((d) => (
                    <option key={d.id} value={d.id}>
                      Dr. {d.firstName} {d.lastName}
                    </option>
                  ))}
                </select>
                {errors.doctorId ? (
                  <p role="alert" className="mt-1 text-xs text-rose-600">{errors.doctorId.message}</p>
                ) : null}
              </div>

              <div>
                <label htmlFor="date" className="block text-xs font-semibold text-slate-700">
                  Date
                </label>
                <input
                  id="date"
                  type="date"
                  {...register("date")}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label htmlFor="startTime" className="block text-xs font-semibold text-slate-700">
                  Start Time (UTC)
                </label>
                <input
                  id="startTime"
                  type="time"
                  {...register("startTime")}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label htmlFor="reason" className="block text-xs font-semibold text-slate-700">
                  Visit Reason
                </label>
                <input
                  id="reason"
                  {...register("reason")}
                  placeholder="Routine follow-up"
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
                {errors.reason ? (
                  <p role="alert" className="mt-1 text-xs text-rose-600">{errors.reason.message}</p>
                ) : null}
              </div>

              <div className="sm:col-span-2 lg:col-span-3">
                <button
                  type="submit"
                  disabled={isSubmitting || createMutation.isPending}
                  className="rounded-full bg-[#14a3b8] px-6 py-2.5 text-sm font-semibold text-white transition hover:bg-[#0e8496] disabled:opacity-60"
                >
                  {createMutation.isPending ? "Booking..." : "Book Appointment"}
                </button>
              </div>
            </form>
          </section>
        ) : null}

        <section className="rounded-2xl border border-slate-200 bg-white p-6">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-900">Schedule View</h2>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setViewMode("calendar")}
                className={`rounded-full px-4 py-1.5 text-xs font-semibold ${
                  viewMode === "calendar"
                    ? "bg-[#14a3b8] text-white"
                    : "border border-slate-200 text-slate-600"
                }`}
              >
                Calendar
              </button>
              <button
                type="button"
                onClick={() => setViewMode("table")}
                className={`rounded-full px-4 py-1.5 text-xs font-semibold ${
                  viewMode === "table"
                    ? "bg-[#14a3b8] text-white"
                    : "border border-slate-200 text-slate-600"
                }`}
              >
                Table
              </button>
            </div>
          </div>

          {appointmentsQuery.isLoading ? (
            <LoadingState label="Loading appointments..." />
          ) : appointmentsQuery.isError ? (
            <ErrorState message="Failed to load appointments." />
          ) : !appointmentsQuery.data?.data.length ? (
            <EmptyState title="No appointments scheduled" description="Book an appointment above to get started." />
          ) : viewMode === "calendar" ? (
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              {groupedByDate.map(([day, items]) => (
                <div key={day} className="rounded-xl border border-slate-200 bg-[#f8fbfc] p-4">
                  <h3 className="text-sm font-bold text-[#0e8496]">{day}</h3>
                  <ul className="mt-3 space-y-2.5">
                    {items.map((item) => (
                      <li key={item.id} className="rounded-xl border border-slate-200 bg-white p-3 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-slate-900">
                            {new Date(item.startAt).toISOString().slice(11, 16)} UTC
                          </span>
                          <StatusBadge status={item.status} />
                        </div>
                        <p className="mt-1 font-medium text-slate-700">
                          {item.patient ? `${item.patient.firstName} ${item.patient.lastName}` : item.reason}
                        </p>
                        <p className="text-slate-500">
                          Dr. {item.doctor?.lastName ?? "Assigned"} · {item.department?.name ?? ""}
                        </p>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="py-2.5 pr-4">Date &amp; Time</th>
                    <th className="py-2.5 pr-4">Patient</th>
                    <th className="py-2.5 pr-4">Doctor</th>
                    <th className="py-2.5 pr-4">Status</th>
                    <th className="py-2.5">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {appointmentsQuery.data.data.map((appt) => (
                    <tr key={appt.id}>
                      <td className="py-3 pr-4">{new Date(appt.startAt).toLocaleString()}</td>
                      <td className="py-3 pr-4">
                        {appt.patient ? `${appt.patient.firstName} ${appt.patient.lastName}` : "Self"}
                      </td>
                      <td className="py-3 pr-4">
                        Dr. {appt.doctor?.firstName} {appt.doctor?.lastName}
                      </td>
                      <td className="py-3 pr-4">
                        <StatusBadge status={appt.status} />
                      </td>
                      <td className="flex flex-wrap gap-2 py-3">
                        {user?.role !== UserRole.PATIENT && appt.status === AppointmentStatus.CONFIRMED ? (
                          <button
                            type="button"
                            onClick={() =>
                              transitionMutation.mutate({ id: appt.id, status: AppointmentStatus.CHECKED_IN })
                            }
                            className="rounded-full bg-[#e6f6f8] px-3 py-1 text-xs font-semibold text-[#0e8496]"
                          >
                            Check In
                          </button>
                        ) : null}
                        {appt.status !== AppointmentStatus.CANCELLED &&
                        appt.status !== AppointmentStatus.COMPLETED ? (
                          <button
                            type="button"
                            onClick={() =>
                              transitionMutation.mutate({ id: appt.id, status: AppointmentStatus.CANCELLED })
                            }
                            className="rounded-full border border-rose-200 px-3 py-1 text-xs font-semibold text-rose-700"
                          >
                            Cancel
                          </button>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </AppShell>
  );
}
