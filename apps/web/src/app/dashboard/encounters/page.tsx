"use client";

import React, { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { UserRole } from "@medicore/shared-types";
import { AppShell } from "../../../components/AppShell";
import { ErrorState, StatusBadge, SuccessBanner } from "../../../components/States";
import { apiFetch, ApiClientError } from "../../../lib/api";
import { useAuth } from "../../../lib/auth-context";

interface EncounterDetail {
  id: string;
  status: string;
  chiefComplaint: string;
  temperatureC?: number | null;
  heartRateBpm?: number | null;
}

export default function EncountersPage() {
  const { user, accessToken } = useAuth();
  const [appointmentId, setAppointmentId] = useState("");
  const [chiefComplaint, setChiefComplaint] = useState("");
  const [encounter, setEncounter] = useState<EncounterDetail | null>(null);
  const [heartRateBpm, setHeartRateBpm] = useState("74");
  const [temperatureC, setTemperatureC] = useState("36.8");
  const [icd10Code, setIcd10Code] = useState("Z00.00");
  const [dxDesc, setDxDesc] = useState("Routine synthetic exam");
  const [medName, setMedName] = useState("Synthetic Vitamin D");
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const openMutation = useMutation({
    mutationFn: () =>
      apiFetch<EncounterDetail>("/encounters", {
        method: "POST",
        token: accessToken,
        body: JSON.stringify({ appointmentId, chiefComplaint })
      }),
    onSuccess: (res) => {
      setErrorMsg(null);
      setEncounter(res.data);
      setFeedback("Encounter opened.");
    },
    onError: (err) => setErrorMsg(err instanceof ApiClientError ? err.message : "Failed to open encounter.")
  });

  const triageMutation = useMutation({
    mutationFn: () =>
      apiFetch<EncounterDetail>(`/encounters/${encounter!.id}/triage`, {
        method: "PATCH",
        token: accessToken,
        body: JSON.stringify({
          heartRateBpm: Number(heartRateBpm),
          temperatureC: Number(temperatureC)
        })
      }),
    onSuccess: (res) => {
      setErrorMsg(null);
      setEncounter(res.data);
      setFeedback("Triage vitals recorded.");
    },
    onError: (err) => setErrorMsg(err instanceof ApiClientError ? err.message : "Triage update failed.")
  });

  const dxMutation = useMutation({
    mutationFn: () =>
      apiFetch(`/diagnoses/encounters/${encounter!.id}/diagnoses`, {
        method: "POST",
        token: accessToken,
        body: JSON.stringify({ icd10Code, description: dxDesc, isPrimary: true })
      }),
    onSuccess: () => {
      setErrorMsg(null);
      setFeedback("Diagnosis recorded.");
    },
    onError: (err) => setErrorMsg(err instanceof ApiClientError ? err.message : "Failed to record diagnosis.")
  });

  const rxMutation = useMutation({
    mutationFn: () =>
      apiFetch(`/prescriptions/encounters/${encounter!.id}/prescriptions`, {
        method: "POST",
        token: accessToken,
        body: JSON.stringify({
          medicationName: medName,
          dosage: "1000 IU",
          frequency: "Daily",
          durationDays: 30
        })
      }),
    onSuccess: () => {
      setErrorMsg(null);
      setFeedback("Prescription issued.");
    },
    onError: (err) => setErrorMsg(err instanceof ApiClientError ? err.message : "Failed to issue prescription.")
  });

  const signMutation = useMutation({
    mutationFn: () =>
      apiFetch<EncounterDetail>(`/encounters/${encounter!.id}/sign`, {
        method: "POST",
        token: accessToken
      }),
    onSuccess: (res) => {
      setErrorMsg(null);
      setEncounter(res.data);
      setFeedback("Encounter signed and locked.");
    },
    onError: (err) => setErrorMsg(err instanceof ApiClientError ? err.message : "Signing failed.")
  });

  return (
    <AppShell title="Clinical Encounters & Triage">
      <div className="space-y-6">
        {feedback ? <SuccessBanner message={feedback} /> : null}
        {errorMsg ? <ErrorState message={errorMsg} /> : null}

        <section className="rounded-2xl border border-slate-200 bg-white p-6">
          <h2 className="text-base font-semibold text-slate-900">Open Clinical Encounter</h2>
          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            <input
              aria-label="Appointment UUID"
              value={appointmentId}
              onChange={(e) => setAppointmentId(e.target.value)}
              placeholder="Checked-in Appointment UUID"
              className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
            <input
              aria-label="Chief complaint"
              value={chiefComplaint}
              onChange={(e) => setChiefComplaint(e.target.value)}
              placeholder="Chief complaint"
              className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
            <button
              type="button"
              onClick={() => openMutation.mutate()}
              disabled={openMutation.isPending}
              className="rounded-full bg-[#14a3b8] px-5 py-2 text-sm font-semibold text-white"
            >
              Open Encounter
            </button>
          </div>
        </section>

        {encounter ? (
          <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900">Encounter {encounter.id}</h3>
                <p className="text-xs text-slate-500">{encounter.chiefComplaint}</p>
              </div>
              <StatusBadge status={encounter.status} />
            </div>

            <div className="grid gap-3 rounded-xl bg-[#f8fbfc] p-4 sm:grid-cols-3">
              <input
                aria-label="Heart rate BPM"
                value={heartRateBpm}
                onChange={(e) => setHeartRateBpm(e.target.value)}
                placeholder="Heart rate (bpm)"
                className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
              />
              <input
                aria-label="Temperature Celsius"
                value={temperatureC}
                onChange={(e) => setTemperatureC(e.target.value)}
                placeholder="Temperature (C)"
                className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
              />
              <button
                type="button"
                onClick={() => triageMutation.mutate()}
                className="rounded-full border border-[#14a3b8] px-4 py-2 text-xs font-semibold text-[#0e8496]"
              >
                Save Triage Vitals
              </button>
            </div>

            {user?.role === UserRole.DOCTOR ? (
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2 rounded-xl border border-slate-200 p-4">
                  <h4 className="text-sm font-semibold text-slate-900">Record Diagnosis (Doctor)</h4>
                  <input
                    aria-label="ICD-10 code"
                    value={icd10Code}
                    onChange={(e) => setIcd10Code(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                  <input
                    aria-label="Diagnosis description"
                    value={dxDesc}
                    onChange={(e) => setDxDesc(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                  <button
                    type="button"
                    onClick={() => dxMutation.mutate()}
                    className="rounded-full bg-[#14a3b8] px-4 py-2 text-xs font-semibold text-white"
                  >
                    Add Diagnosis
                  </button>
                </div>

                <div className="space-y-2 rounded-xl border border-slate-200 p-4">
                  <h4 className="text-sm font-semibold text-slate-900">Issue Prescription (Doctor)</h4>
                  <input
                    aria-label="Medication name"
                    value={medName}
                    onChange={(e) => setMedName(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                  <button
                    type="button"
                    onClick={() => rxMutation.mutate()}
                    className="rounded-full bg-[#14a3b8] px-4 py-2 text-xs font-semibold text-white"
                  >
                    Issue Prescription
                  </button>
                </div>

                <div className="sm:col-span-2">
                  <button
                    type="button"
                    onClick={() => signMutation.mutate()}
                    className="rounded-full bg-slate-900 px-6 py-2.5 text-sm font-semibold text-white"
                  >
                    Sign &amp; Lock Encounter
                  </button>
                </div>
              </div>
            ) : null}
          </section>
        ) : null}
      </div>
    </AppShell>
  );
}
