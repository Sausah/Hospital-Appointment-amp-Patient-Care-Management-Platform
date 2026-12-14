"use client";

import React, { useState } from "react";
import { useParams } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ConsentScope, ConsentStatus, UserRole } from "@medicore/shared-types";
import { AppShell } from "../../../../components/AppShell";
import {
  EmptyState,
  ErrorState,
  LoadingState,
  StatusBadge,
  SuccessBanner
} from "../../../../components/States";
import { apiFetch, ApiClientError } from "../../../../lib/api";
import { useAuth } from "../../../../lib/auth-context";

interface PatientDetail {
  id: string;
  mrn: string;
  firstName: string;
  lastName: string;
  dateOfBirth: string;
  gender: string;
  phone: string;
  address: string;
  bloodGroup: string;
}

interface ConsentRow {
  id: string;
  scope: ConsentScope;
  status: ConsentStatus;
  granteeRole: UserRole | null;
  purpose: string;
  grantedAt: string;
}

export default function PatientProfilePage() {
  const { id } = useParams<{ id: string }>();
  const { user, accessToken } = useAuth();
  const qc = useQueryClient();
  const [scope, setScope] = useState<ConsentScope>(ConsentScope.CLINICAL_READ);
  const [granteeRole, setGranteeRole] = useState<UserRole>(UserRole.DOCTOR);
  const [purpose, setPurpose] = useState("Authorized care coordination");
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const patientQuery = useQuery({
    queryKey: ["patient", id, accessToken],
    enabled: Boolean(accessToken && id),
    queryFn: () => apiFetch<PatientDetail>(`/patients/${id}`, { token: accessToken })
  });

  const consentsQuery = useQuery({
    queryKey: ["consents", id, accessToken],
    enabled: Boolean(accessToken && id),
    queryFn: () => apiFetch<ConsentRow[]>(`/consents/patient/${id}`, { token: accessToken })
  });

  const grantMutation = useMutation({
    mutationFn: () =>
      apiFetch("/consents", {
        method: "POST",
        token: accessToken,
        body: JSON.stringify({ patientId: id, granteeRole, scope, purpose })
      }),
    onSuccess: () => {
      setErrorMsg(null);
      setFeedback("Consent granted.");
      void qc.invalidateQueries({ queryKey: ["consents", id] });
    },
    onError: (err) => setErrorMsg(err instanceof ApiClientError ? err.message : "Failed to grant consent.")
  });

  const revokeMutation = useMutation({
    mutationFn: (consentId: string) =>
      apiFetch(`/consents/${consentId}/revoke`, { method: "PATCH", token: accessToken }),
    onSuccess: () => {
      setErrorMsg(null);
      setFeedback("Consent revoked.");
      void qc.invalidateQueries({ queryKey: ["consents", id] });
    },
    onError: (err) => setErrorMsg(err instanceof ApiClientError ? err.message : "Failed to revoke consent.")
  });

  const canManageConsent =
    user?.role === UserRole.PATIENT ||
    user?.role === UserRole.RECEPTIONIST ||
    user?.role === UserRole.HOSPITAL_ADMIN;

  return (
    <AppShell title="Patient Profile & Consent Management">
      <div className="space-y-6">
        {feedback ? <SuccessBanner message={feedback} /> : null}
        {errorMsg ? <ErrorState message={errorMsg} /> : null}

        {patientQuery.isLoading ? (
          <LoadingState label="Loading patient record..." />
        ) : patientQuery.isError ? (
          <ErrorState message={(patientQuery.error as Error)?.message ?? "Access denied or patient not found."} />
        ) : patientQuery.data ? (
          <section className="rounded-2xl border border-slate-200 bg-white p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="font-mono text-xs font-semibold text-[#0e8496]">{patientQuery.data.data.mrn}</p>
                <h2 className="text-xl font-bold text-slate-900">
                  {patientQuery.data.data.firstName} {patientQuery.data.data.lastName}
                </h2>
              </div>
              <StatusBadge status={`Blood: ${patientQuery.data.data.bloodGroup}`} />
            </div>
            <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-3">
              <div>
                <dt className="text-xs text-slate-500">Gender</dt>
                <dd className="font-medium text-slate-900">{patientQuery.data.data.gender}</dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Phone</dt>
                <dd className="font-medium text-slate-900">{patientQuery.data.data.phone}</dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Address</dt>
                <dd className="font-medium text-slate-900">{patientQuery.data.data.address}</dd>
              </div>
            </dl>
          </section>
        ) : null}

        <section className="rounded-2xl border border-slate-200 bg-white p-6">
          <h3 className="text-base font-semibold text-slate-900">Record Access Consents</h3>
          {canManageConsent ? (
            <div className="mt-4 grid gap-3 rounded-xl border border-slate-200 bg-[#f8fbfc] p-4 sm:grid-cols-4">
              <select
                aria-label="Consent scope"
                value={scope}
                onChange={(e) => setScope(e.target.value as ConsentScope)}
                className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                {Object.values(ConsentScope).map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
              <select
                aria-label="Grantee role"
                value={granteeRole}
                onChange={(e) => setGranteeRole(e.target.value as UserRole)}
                className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value={UserRole.DOCTOR}>DOCTOR</option>
                <option value={UserRole.NURSE}>NURSE</option>
                <option value={UserRole.LAB_TECHNICIAN}>LAB_TECHNICIAN</option>
              </select>
              <input
                aria-label="Consent purpose"
                value={purpose}
                onChange={(e) => setPurpose(e.target.value)}
                className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
              />
              <button
                type="button"
                onClick={() => grantMutation.mutate()}
                disabled={grantMutation.isPending}
                className="rounded-full bg-[#14a3b8] px-4 py-2 text-xs font-semibold text-white"
              >
                Grant Consent
              </button>
            </div>
          ) : null}

          <div className="mt-4">
            {consentsQuery.isLoading ? (
              <LoadingState label="Loading consents..." />
            ) : !consentsQuery.data?.data.length ? (
              <EmptyState title="No consent records" description="Grant a scope above to authorize clinical or AI access." />
            ) : (
              <ul className="divide-y divide-slate-100">
                {consentsQuery.data.data.map((c) => (
                  <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                    <div>
                      <p className="font-semibold text-slate-900">
                        {c.scope} · {c.granteeRole ?? "Any authorized"}
                      </p>
                      <p className="text-xs text-slate-500">{c.purpose}</p>
                    </div>
                    <div className="flex items-center gap-3">
                      <StatusBadge status={c.status} />
                      {c.status === ConsentStatus.GRANTED &&
                      (user?.role === UserRole.PATIENT || user?.role === UserRole.HOSPITAL_ADMIN) ? (
                        <button
                          type="button"
                          onClick={() => revokeMutation.mutate(c.id)}
                          className="rounded-full border border-rose-200 px-3 py-1 text-xs font-semibold text-rose-700"
                        >
                          Revoke
                        </button>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      </div>
    </AppShell>
  );
}
