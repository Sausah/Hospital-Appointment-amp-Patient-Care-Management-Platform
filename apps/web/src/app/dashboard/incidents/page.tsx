"use client";

import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { IncidentCategory, IncidentSeverity, IncidentStatus, UserRole } from "@medicore/shared-types";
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

interface IncidentRow {
  id: string;
  category: IncidentCategory;
  severity: IncidentSeverity;
  status: IncidentStatus;
  title: string;
  description: string;
  createdAt: string;
}

export default function IncidentsPage() {
  const { user, accessToken } = useAuth();
  const qc = useQueryClient();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState<IncidentCategory>(IncidentCategory.SYSTEM);
  const [severity, setSeverity] = useState<IncidentSeverity>(IncidentSeverity.MEDIUM);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const incidentsQuery = useQuery({
    queryKey: ["incidents", accessToken],
    enabled: Boolean(accessToken),
    queryFn: () => apiFetch<IncidentRow[]>("/incidents?page=1&limit=30", { token: accessToken })
  });

  const reportMutation = useMutation({
    mutationFn: () =>
      apiFetch("/incidents", {
        method: "POST",
        token: accessToken,
        body: JSON.stringify({ category, severity, title, description })
      }),
    onSuccess: () => {
      setErrorMsg(null);
      setFeedback("Incident reported.");
      setTitle("");
      setDescription("");
      void qc.invalidateQueries({ queryKey: ["incidents"] });
    },
    onError: (err) => setErrorMsg(err instanceof ApiClientError ? err.message : "Failed to submit incident.")
  });

  const transitionMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: IncidentStatus }) =>
      apiFetch(`/incidents/${id}/status`, {
        method: "PATCH",
        token: accessToken,
        body: JSON.stringify({ status })
      }),
    onSuccess: () => {
      setErrorMsg(null);
      setFeedback("Incident status updated.");
      void qc.invalidateQueries({ queryKey: ["incidents"] });
    },
    onError: (err) => setErrorMsg(err instanceof ApiClientError ? err.message : "Status update failed.")
  });

  return (
    <AppShell title="Incident Management">
      <div className="space-y-6">
        {feedback ? <SuccessBanner message={feedback} /> : null}
        {errorMsg ? <ErrorState message={errorMsg} /> : null}

        <section className="rounded-2xl border border-slate-200 bg-white p-6">
          <h2 className="text-base font-semibold text-slate-900">Report Safety, Privacy or System Incident</h2>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <select
              aria-label="Incident category"
              value={category}
              onChange={(e) => setCategory(e.target.value as IncidentCategory)}
              className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
            >
              {Object.values(IncidentCategory).map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
            <select
              aria-label="Incident severity"
              value={severity}
              onChange={(e) => setSeverity(e.target.value as IncidentSeverity)}
              className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
            >
              {Object.values(IncidentSeverity).map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
            <input
              aria-label="Incident title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Short incident title"
              className="rounded-xl border border-slate-300 px-3 py-2 text-sm sm:col-span-2"
            />
            <textarea
              aria-label="Incident description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={3}
              placeholder="Describe the operational or security observation (no real PHI)..."
              className="rounded-xl border border-slate-300 px-3 py-2 text-sm sm:col-span-2"
            />
            <div>
              <button
                type="button"
                onClick={() => reportMutation.mutate()}
                className="rounded-full bg-[#14a3b8] px-5 py-2 text-xs font-semibold text-white"
              >
                Submit Incident
              </button>
            </div>
          </div>
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-6">
          <h2 className="mb-4 text-base font-semibold text-slate-900">Tracked Incidents</h2>
          {incidentsQuery.isLoading ? (
            <LoadingState label="Loading incidents..." />
          ) : incidentsQuery.isError ? (
            <ErrorState message="Could not load incidents." />
          ) : !incidentsQuery.data?.data.length ? (
            <EmptyState title="No incidents reported" description="Submitted incidents appear here." />
          ) : (
            <ul className="divide-y divide-slate-100">
              {incidentsQuery.data.data.map((inc) => (
                <li key={inc.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                  <div>
                    <p className="font-semibold text-slate-900">{inc.title}</p>
                    <p className="text-xs text-slate-500">
                      {inc.category} · {inc.severity} · {inc.description}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <StatusBadge status={inc.status} />
                    {user?.role === UserRole.HOSPITAL_ADMIN && inc.status === IncidentStatus.OPEN ? (
                      <button
                        type="button"
                        onClick={() => transitionMutation.mutate({ id: inc.id, status: IncidentStatus.TRIAGED })}
                        className="rounded-full bg-[#e6f6f8] px-3 py-1 text-xs font-semibold text-[#0e8496]"
                      >
                        Triage
                      </button>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </AppShell>
  );
}
