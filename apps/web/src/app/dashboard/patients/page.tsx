"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { UserRole } from "@medicore/shared-types";
import { AppShell } from "../../../components/AppShell";
import { EmptyState, ErrorState, LoadingState } from "../../../components/States";
import { apiFetch } from "../../../lib/api";
import { useAuth } from "../../../lib/auth-context";

interface PatientRow {
  id: string;
  mrn: string;
  firstName: string;
  lastName: string;
  gender: string;
  bloodGroup: string;
  phone: string;
}

export default function PatientsPage() {
  const { user, accessToken } = useAuth();
  const [search, setSearch] = useState("");

  const isPatientRole = user?.role === UserRole.PATIENT;

  const listQuery = useQuery({
    queryKey: ["patients-list", search, accessToken],
    enabled: Boolean(accessToken) && !isPatientRole,
    queryFn: () =>
      apiFetch<PatientRow[]>(`/patients?page=1&limit=30&search=${encodeURIComponent(search)}`, {
        token: accessToken
      })
  });

  return (
    <AppShell title="Patients & Consents">
      <div className="space-y-6">
        {isPatientRole && user?.patientProfileId ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-6">
            <h2 className="text-base font-semibold text-slate-900">Your Patient Profile &amp; Consents</h2>
            <p className="mt-1 text-sm text-slate-600">
              Manage your synthetic demographics, view prescriptions, and grant or revoke record consent.
            </p>
            <Link
              href={`/dashboard/patients/${user.patientProfileId}`}
              className="mt-4 inline-flex rounded-full bg-[#14a3b8] px-5 py-2 text-sm font-semibold text-white"
            >
              Open My Profile &amp; Consents
            </Link>
          </div>
        ) : (
          <section className="rounded-2xl border border-slate-200 bg-white p-6">
            <div className="mb-4 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
              <h2 className="text-base font-semibold text-slate-900">Synthetic Patient Directory</h2>
              <input
                type="search"
                aria-label="Search patients by name or MRN"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search name or MRN..."
                className="rounded-xl border border-slate-300 px-3.5 py-2 text-sm sm:w-72"
              />
            </div>

            {listQuery.isLoading ? (
              <LoadingState label="Searching patients..." />
            ) : listQuery.isError ? (
              <ErrorState message="Unable to load patient directory." />
            ) : !listQuery.data?.data.length ? (
              <EmptyState title="No patients found" description="Adjust your search filter or register a synthetic patient." />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-200 text-xs uppercase text-slate-500">
                    <tr>
                      <th className="py-2.5 pr-4">MRN</th>
                      <th className="py-2.5 pr-4">Name</th>
                      <th className="py-2.5 pr-4">Blood Group</th>
                      <th className="py-2.5 pr-4">Phone</th>
                      <th className="py-2.5">Profile</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {listQuery.data.data.map((p) => (
                      <tr key={p.id}>
                        <td className="py-3 pr-4 font-mono text-xs text-slate-700">{p.mrn}</td>
                        <td className="py-3 pr-4 font-medium text-slate-900">
                          {p.firstName} {p.lastName}
                        </td>
                        <td className="py-3 pr-4">{p.bloodGroup}</td>
                        <td className="py-3 pr-4">{p.phone}</td>
                        <td className="py-3">
                          <Link
                            href={`/dashboard/patients/${p.id}`}
                            className="rounded-full bg-[#e6f6f8] px-3 py-1 text-xs font-semibold text-[#0e8496]"
                          >
                            View Profile
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}
      </div>
    </AppShell>
  );
}
