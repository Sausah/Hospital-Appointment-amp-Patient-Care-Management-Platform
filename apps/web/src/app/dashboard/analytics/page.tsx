"use client";

import React from "react";
import { useQuery } from "@tanstack/react-query";
import { AppShell } from "../../../components/AppShell";
import { ErrorState, LoadingState, StatCard } from "../../../components/States";
import { analyticsFetch } from "../../../lib/api";
import { useAuth } from "../../../lib/auth-context";

interface AnalyticsOverview {
  roleScope: string;
  diagnosticGenerationAllowed: boolean;
  appointments: {
    totalAppointments: number;
    noShowRatePct: number;
    completionRatePct: number;
    byDepartment: Array<{ department_name: string; total: number; completed: number }>;
  };
  laboratory?: {
    totalOrders: number;
    verifiedCount: number;
    pendingCount: number;
    avgTurnaroundMinutes: number;
  } | null;
  billing?: {
    totalInvoices: number;
    totalBilledCents: number;
    outstandingCents: number;
    collectionRatePct: number;
  } | null;
}

export default function AnalyticsPage() {
  const { accessToken } = useAuth();

  const overviewQuery = useQuery({
    queryKey: ["analytics-overview", accessToken],
    enabled: Boolean(accessToken),
    queryFn: () => analyticsFetch<AnalyticsOverview>("/analytics/overview", { token: accessToken })
  });

  const data = overviewQuery.data?.data;

  return (
    <AppShell title="Operational Analytics">
      <div className="space-y-6">
        <div className="rounded-xl border border-[#14a3b8]/30 bg-[#e6f6f8] px-4 py-3 text-xs font-medium text-[#0e8496]">
          Operational KPIs only (Pandas aggregation). Automated medical diagnosis or treatment generation is strictly disabled.
        </div>

        {overviewQuery.isLoading ? (
          <LoadingState label="Computing operational KPIs..." />
        ) : overviewQuery.isError ? (
          <ErrorState message={(overviewQuery.error as Error)?.message ?? "Analytics unavailable for this role."} />
        ) : data ? (
          <>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <StatCard label="Total Appointments" value={data.appointments.totalAppointments} />
              <StatCard label="Completion Rate" value={`${data.appointments.completionRatePct}%`} />
              <StatCard label="No-Show Rate" value={`${data.appointments.noShowRatePct}%`} />
              {data.laboratory ? (
                <StatCard
                  label="Lab Avg Turnaround"
                  value={`${data.laboratory.avgTurnaroundMinutes} min`}
                  hint={`${data.laboratory.pendingCount} pending`}
                />
              ) : null}
              {data.billing ? (
                <StatCard
                  label="Billing Collection"
                  value={`${data.billing.collectionRatePct}%`}
                  hint={`$${(data.billing.outstandingCents / 100).toFixed(2)} outstanding`}
                />
              ) : null}
            </div>

            <section className="rounded-2xl border border-slate-200 bg-white p-6">
              <h2 className="mb-3 text-base font-semibold text-slate-900">Department Load</h2>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-200 text-xs uppercase text-slate-500">
                    <tr>
                      <th className="py-2 pr-4">Department</th>
                      <th className="py-2 pr-4">Total Appointments</th>
                      <th className="py-2">Completed</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.appointments.byDepartment.map((dept) => (
                      <tr key={dept.department_name}>
                        <td className="py-2.5 pr-4 font-medium text-slate-900">{dept.department_name}</td>
                        <td className="py-2.5 pr-4">{dept.total}</td>
                        <td className="py-2.5">{dept.completed}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </>
        ) : null}
      </div>
    </AppShell>
  );
}
