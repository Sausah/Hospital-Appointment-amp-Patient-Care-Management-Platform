"use client";

import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AppShell } from "../../../components/AppShell";
import { EmptyState, ErrorState, LoadingState, StatusBadge } from "../../../components/States";
import { apiFetch } from "../../../lib/api";
import { useAuth } from "../../../lib/auth-context";

interface AuditRow {
  id: string;
  actorRole: string;
  action: string;
  resourceType: string;
  resourceId: string | null;
  outcome: string;
  createdAt: string;
}

export default function AuditPage() {
  const { accessToken } = useAuth();
  const [resourceFilter, setResourceFilter] = useState("");

  const auditQuery = useQuery({
    queryKey: ["audit-logs", resourceFilter, accessToken],
    enabled: Boolean(accessToken),
    queryFn: () => {
      const qs = resourceFilter ? `&resourceType=${encodeURIComponent(resourceFilter)}` : "";
      return apiFetch<AuditRow[]>(`/audit-logs?page=1&limit=40${qs}`, { token: accessToken });
    }
  });

  return (
    <AppShell title="Immutable Audit Logs">
      <section className="rounded-2xl border border-slate-200 bg-white p-6">
        <div className="mb-4 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Security &amp; Clinical Access Trail</h2>
            <p className="text-xs text-slate-500">Append-only audit records with PHI redaction.</p>
          </div>
          <input
            aria-label="Filter by resource type"
            value={resourceFilter}
            onChange={(e) => setResourceFilter(e.target.value)}
            placeholder="Filter resource (e.g. Patient, Invoice)"
            className="rounded-xl border border-slate-300 px-3 py-2 text-sm sm:w-64"
          />
        </div>

        {auditQuery.isLoading ? (
          <LoadingState label="Loading audit log stream..." />
        ) : auditQuery.isError ? (
          <ErrorState message={(auditQuery.error as Error)?.message ?? "Admin access required for audit logs."} />
        ) : !auditQuery.data?.data.length ? (
          <EmptyState title="No audit events" description="Security and clinical actions will appear here." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs sm:text-sm">
              <thead className="border-b border-slate-200 text-xs uppercase text-slate-500">
                <tr>
                  <th className="py-2.5 pr-4">Timestamp</th>
                  <th className="py-2.5 pr-4">Role</th>
                  <th className="py-2.5 pr-4">Action</th>
                  <th className="py-2.5 pr-4">Resource</th>
                  <th className="py-2.5">Outcome</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {auditQuery.data.data.map((row) => (
                  <tr key={row.id}>
                    <td className="py-2.5 pr-4 text-slate-500">{new Date(row.createdAt).toLocaleString()}</td>
                    <td className="py-2.5 pr-4 font-semibold">{row.actorRole}</td>
                    <td className="py-2.5 pr-4 font-mono text-xs">{row.action}</td>
                    <td className="py-2.5 pr-4">{row.resourceType}</td>
                    <td className="py-2.5">
                      <StatusBadge status={row.outcome} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </AppShell>
  );
}
