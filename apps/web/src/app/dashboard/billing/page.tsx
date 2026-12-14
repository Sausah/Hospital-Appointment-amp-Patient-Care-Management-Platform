"use client";

import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { InvoiceStatus, PaymentMethod, UserRole } from "@medicore/shared-types";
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

interface InvoiceRow {
  id: string;
  invoiceNumber: string;
  status: InvoiceStatus;
  totalCents: number;
  balanceDueCents: number;
  issuedAt: string;
}

export default function BillingPage() {
  const { user, accessToken } = useAuth();
  const qc = useQueryClient();
  const [selectedInvoiceId, setSelectedInvoiceId] = useState("");
  const [amountCents, setAmountCents] = useState("5000");
  const [reference, setReference] = useState("SYN-PAY-001");
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const invoicesQuery = useQuery({
    queryKey: ["invoices", accessToken],
    enabled: Boolean(accessToken),
    queryFn: () => apiFetch<InvoiceRow[]>("/billing/invoices?page=1&limit=30", { token: accessToken })
  });

  const payMutation = useMutation({
    mutationFn: () =>
      apiFetch(`/billing/invoices/${selectedInvoiceId}/payments`, {
        method: "POST",
        token: accessToken,
        body: JSON.stringify({
          amountCents: Number(amountCents),
          method: PaymentMethod.CARD,
          reference
        })
      }),
    onSuccess: () => {
      setErrorMsg(null);
      setFeedback("Payment recorded.");
      setSelectedInvoiceId("");
      void qc.invalidateQueries({ queryKey: ["invoices"] });
    },
    onError: (err) => setErrorMsg(err instanceof ApiClientError ? err.message : "Payment failed.")
  });

  const voidMutation = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/billing/invoices/${id}/void`, { method: "POST", token: accessToken }),
    onSuccess: () => {
      setErrorMsg(null);
      setFeedback("Invoice voided.");
      void qc.invalidateQueries({ queryKey: ["invoices"] });
    },
    onError: (err) => setErrorMsg(err instanceof ApiClientError ? err.message : "Void failed.")
  });

  return (
    <AppShell title="Billing & Invoices">
      <div className="space-y-6">
        {feedback ? <SuccessBanner message={feedback} /> : null}
        {errorMsg ? <ErrorState message={errorMsg} /> : null}

        {user?.role === UserRole.BILLING_OFFICER && selectedInvoiceId ? (
          <section className="rounded-2xl border border-slate-200 bg-white p-6">
            <h2 className="text-base font-semibold text-slate-900">Record Payment for {selectedInvoiceId}</h2>
            <div className="mt-3 flex flex-wrap gap-3">
              <input
                aria-label="Payment amount in cents"
                type="number"
                value={amountCents}
                onChange={(e) => setAmountCents(e.target.value)}
                className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
              <input
                aria-label="Payment reference"
                value={reference}
                onChange={(e) => setReference(e.target.value)}
                className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
              <button
                type="button"
                onClick={() => payMutation.mutate()}
                className="rounded-full bg-[#14a3b8] px-5 py-2 text-xs font-semibold text-white"
              >
                Submit Payment
              </button>
            </div>
          </section>
        ) : null}

        <section className="rounded-2xl border border-slate-200 bg-white p-6">
          <h2 className="mb-4 text-base font-semibold text-slate-900">Invoices</h2>
          {invoicesQuery.isLoading ? (
            <LoadingState label="Loading invoices..." />
          ) : invoicesQuery.isError ? (
            <ErrorState message="Could not load invoices." />
          ) : !invoicesQuery.data?.data.length ? (
            <EmptyState title="No invoices found" description="Issued invoices will appear here." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="py-2.5 pr-4">Invoice #</th>
                    <th className="py-2.5 pr-4">Total</th>
                    <th className="py-2.5 pr-4">Balance Due</th>
                    <th className="py-2.5 pr-4">Status</th>
                    <th className="py-2.5">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {invoicesQuery.data.data.map((inv) => (
                    <tr key={inv.id}>
                      <td className="py-3 pr-4 font-mono text-xs">{inv.invoiceNumber}</td>
                      <td className="py-3 pr-4">${(inv.totalCents / 100).toFixed(2)}</td>
                      <td className="py-3 pr-4 font-semibold">${(inv.balanceDueCents / 100).toFixed(2)}</td>
                      <td className="py-3 pr-4">
                        <StatusBadge status={inv.status} />
                      </td>
                      <td className="flex flex-wrap gap-2 py-3">
                        {user?.role === UserRole.BILLING_OFFICER &&
                        inv.balanceDueCents > 0 &&
                        inv.status !== InvoiceStatus.VOID ? (
                          <button
                            type="button"
                            onClick={() => setSelectedInvoiceId(inv.id)}
                            className="rounded-full bg-[#14a3b8] px-3 py-1 text-xs font-semibold text-white"
                          >
                            Record Payment
                          </button>
                        ) : null}
                        {(user?.role === UserRole.BILLING_OFFICER ||
                          user?.role === UserRole.HOSPITAL_ADMIN) &&
                        inv.status === InvoiceStatus.ISSUED ? (
                          <button
                            type="button"
                            onClick={() => voidMutation.mutate(inv.id)}
                            className="rounded-full border border-rose-200 px-3 py-1 text-xs font-semibold text-rose-700"
                          >
                            Void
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
