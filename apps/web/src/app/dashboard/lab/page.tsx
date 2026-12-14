"use client";

import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { LabOrderStatus, UserRole } from "@medicore/shared-types";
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

interface LabOrderRow {
  id: string;
  testCode: string;
  testName: string;
  priority: string;
  status: LabOrderStatus;
  patient?: { firstName: string; lastName: string; mrn: string };
  results: Array<{ id: string; value: string; unit?: string; abnormalFlag: string }>;
}

export default function LabPage() {
  const { user, accessToken } = useAuth();
  const qc = useQueryClient();
  const [selectedOrderId, setSelectedOrderId] = useState<string>("");
  const [resultValue, setResultValue] = useState("");
  const [resultUnit, setResultUnit] = useState("g/dL");
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const labQuery = useQuery({
    queryKey: ["lab-orders", accessToken],
    enabled: Boolean(accessToken),
    queryFn: () => apiFetch<LabOrderRow[]>("/lab-orders?page=1&limit=30", { token: accessToken })
  });

  const statusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: LabOrderStatus }) =>
      apiFetch(`/lab-orders/${id}/status`, {
        method: "PATCH",
        token: accessToken,
        body: JSON.stringify({ status })
      }),
    onSuccess: () => {
      setErrorMsg(null);
      setFeedback("Lab order status updated.");
      void qc.invalidateQueries({ queryKey: ["lab-orders"] });
    },
    onError: (err) => setErrorMsg(err instanceof ApiClientError ? err.message : "Update failed.")
  });

  const resultMutation = useMutation({
    mutationFn: () =>
      apiFetch(`/lab-orders/${selectedOrderId}/results`, {
        method: "POST",
        token: accessToken,
        body: JSON.stringify({ value: resultValue, unit: resultUnit, abnormalFlag: "NORMAL" })
      }),
    onSuccess: () => {
      setErrorMsg(null);
      setFeedback("Lab result submitted.");
      setResultValue("");
      setSelectedOrderId("");
      void qc.invalidateQueries({ queryKey: ["lab-orders"] });
    },
    onError: (err) => setErrorMsg(err instanceof ApiClientError ? err.message : "Result entry failed.")
  });

  const verifyMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/lab-orders/${id}/verify`, { method: "POST", token: accessToken }),
    onSuccess: () => {
      setErrorMsg(null);
      setFeedback("Lab result verified and released.");
      void qc.invalidateQueries({ queryKey: ["lab-orders"] });
    },
    onError: (err) => setErrorMsg(err instanceof ApiClientError ? err.message : "Verification failed.")
  });

  return (
    <AppShell title="Laboratory Workflow">
      <div className="space-y-6">
        {feedback ? <SuccessBanner message={feedback} /> : null}
        {errorMsg ? <ErrorState message={errorMsg} /> : null}

        {user?.role === UserRole.LAB_TECHNICIAN && selectedOrderId ? (
          <section className="rounded-2xl border border-slate-200 bg-white p-6">
            <h2 className="text-base font-semibold text-slate-900">Enter Result for Order {selectedOrderId}</h2>
            <div className="mt-3 flex flex-wrap gap-3">
              <input
                aria-label="Measured result value"
                value={resultValue}
                onChange={(e) => setResultValue(e.target.value)}
                placeholder="Measured value (e.g. 14.2)"
                className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
              <input
                aria-label="Measurement unit"
                value={resultUnit}
                onChange={(e) => setResultUnit(e.target.value)}
                placeholder="Unit"
                className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
              <button
                type="button"
                onClick={() => resultMutation.mutate()}
                className="rounded-full bg-[#14a3b8] px-5 py-2 text-xs font-semibold text-white"
              >
                Submit Result
              </button>
            </div>
          </section>
        ) : null}

        <section className="rounded-2xl border border-slate-200 bg-white p-6">
          <h2 className="mb-4 text-base font-semibold text-slate-900">Diagnostic Orders</h2>
          {labQuery.isLoading ? (
            <LoadingState label="Loading lab queue..." />
          ) : labQuery.isError ? (
            <ErrorState message="Could not load laboratory orders." />
          ) : !labQuery.data?.data.length ? (
            <EmptyState title="No lab orders" description="Ordered laboratory tests will appear here." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="py-2.5 pr-4">Test</th>
                    <th className="py-2.5 pr-4">Patient</th>
                    <th className="py-2.5 pr-4">Priority</th>
                    <th className="py-2.5 pr-4">Status</th>
                    <th className="py-2.5 pr-4">Result</th>
                    <th className="py-2.5">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {labQuery.data.data.map((order) => (
                    <tr key={order.id}>
                      <td className="py-3 pr-4 font-medium text-slate-900">
                        {order.testCode} — {order.testName}
                      </td>
                      <td className="py-3 pr-4">
                        {order.patient ? `${order.patient.firstName} ${order.patient.lastName}` : "Patient"}
                      </td>
                      <td className="py-3 pr-4">{order.priority}</td>
                      <td className="py-3 pr-4">
                        <StatusBadge status={order.status} />
                      </td>
                      <td className="py-3 pr-4 text-xs">
                        {order.results.length
                          ? `${order.results[0]?.value} ${order.results[0]?.unit ?? ""} (${order.results[0]?.abnormalFlag})`
                          : "Pending verification"}
                      </td>
                      <td className="flex flex-wrap gap-2 py-3">
                        {user?.role === UserRole.LAB_TECHNICIAN && order.status === LabOrderStatus.ORDERED ? (
                          <button
                            type="button"
                            onClick={() => statusMutation.mutate({ id: order.id, status: LabOrderStatus.COLLECTED })}
                            className="rounded-full bg-[#e6f6f8] px-3 py-1 text-xs font-semibold text-[#0e8496]"
                          >
                            Collect
                          </button>
                        ) : null}
                        {user?.role === UserRole.LAB_TECHNICIAN &&
                        (order.status === LabOrderStatus.COLLECTED ||
                          order.status === LabOrderStatus.IN_PROGRESS) ? (
                          <button
                            type="button"
                            onClick={() => setSelectedOrderId(order.id)}
                            className="rounded-full bg-[#14a3b8] px-3 py-1 text-xs font-semibold text-white"
                          >
                            Enter Result
                          </button>
                        ) : null}
                        {user?.role === UserRole.LAB_TECHNICIAN && order.status === LabOrderStatus.RESULTED ? (
                          <button
                            type="button"
                            onClick={() => verifyMutation.mutate(order.id)}
                            className="rounded-full bg-emerald-600 px-3 py-1 text-xs font-semibold text-white"
                          >
                            Verify &amp; Release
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
