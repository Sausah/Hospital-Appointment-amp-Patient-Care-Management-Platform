"use client";

import React from "react";
import type { StreamEvent } from "../lib/api";
import { StatusBadge } from "./States";

export type ApprovalCardData = NonNullable<StreamEvent["pendingApproval"]> & {
  execution_result?: {
    persisted?: boolean;
    resourceType?: string;
    resourceId?: string;
    status?: string;
  } | null;
};

export function AiApprovalCard({
  approval,
  onDecision,
  disabled
}: {
  approval: ApprovalCardData;
  onDecision: (approvalId: string, decision: "APPROVED" | "REJECTED") => void;
  disabled?: boolean;
}) {
  return (
    <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
      <div className="flex items-center justify-between gap-2">
        <span className="font-bold uppercase tracking-wide">
          Human Approval Required: {approval.tool_name}
        </span>
        <StatusBadge status={approval.status} />
      </div>
      <pre className="mt-2 overflow-x-auto rounded-lg bg-white/80 p-2 font-mono text-[11px] text-slate-700">
        {JSON.stringify(approval.tool_args, null, 2)}
      </pre>
      {approval.execution_result?.resourceId ? (
        <p className="mt-2 rounded-lg bg-emerald-50 px-2.5 py-1.5 font-medium text-emerald-800">
          Persisted {approval.execution_result.resourceType}: {approval.execution_result.resourceId}
        </p>
      ) : null}
      {approval.status === "PENDING" ? (
        <div className="mt-3 flex gap-2">
          <button
            type="button"
            disabled={disabled}
            onClick={() => onDecision(approval.id, "APPROVED")}
            className="rounded-full bg-[#14a3b8] px-4 py-1.5 font-semibold text-white hover:bg-[#0e8496] disabled:opacity-60"
          >
            Approve &amp; Execute
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => onDecision(approval.id, "REJECTED")}
            className="rounded-full border border-rose-300 bg-white px-4 py-1.5 font-semibold text-rose-700"
          >
            Reject
          </button>
        </div>
      ) : null}
    </div>
  );
}
