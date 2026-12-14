"use client";

import React, { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { ShieldAlert, Sparkles, ThumbsUp } from "lucide-react";
import { AppShell } from "../../../components/AppShell";
import { AiApprovalCard, type ApprovalCardData } from "../../../components/AiApprovalCard";
import { ErrorState, SuccessBanner } from "../../../components/States";
import {
  analyticsFetch,
  apiFetch,
  ApiClientError,
  streamAiChat,
  type StreamEvent
} from "../../../lib/api";
import { useAuth } from "../../../lib/auth-context";

interface ChatTurn {
  id: string;
  sender: "USER" | "ASSISTANT";
  text: string;
  citations?: StreamEvent["citations"];
  pendingApproval?: ApprovalCardData | null;
}

export default function AiAssistantPage() {
  const { accessToken } = useAuth();
  const [input, setInput] = useState("");
  const [promptVersion, setPromptVersion] = useState("v1");
  const [conversationId, setConversationId] = useState<string | undefined>(undefined);
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [isStreaming, setIsStreaming] = useState(false);
  const [feedbackBanner, setFeedbackBanner] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const approvalMutation = useMutation({
    mutationFn: ({ id, decision }: { id: string; decision: "APPROVED" | "REJECTED" }) =>
      apiFetch<{ status: string; execution_result?: ApprovalCardData["execution_result"] }>(
        `/ai/approvals/${id}/decision`,
        {
          method: "POST",
          token: accessToken,
          body: JSON.stringify({ decision })
        }
      ),
    onSuccess: (res, vars) => {
      setTurns((prev) =>
        prev.map((t) =>
          t.pendingApproval?.id === vars.id
            ? {
                ...t,
                pendingApproval: {
                  ...t.pendingApproval,
                  status: res.data.status,
                  execution_result: res.data.execution_result
                }
              }
            : t
        )
      );
      setFeedbackBanner(`Tool proposal ${res.data.status.toLowerCase()}.`);
    },
    onError: (err) => setErrorMsg(err instanceof ApiClientError ? err.message : "Approval failed.")
  });

  const feedbackMutation = useMutation({
    mutationFn: (messageId: string) =>
      analyticsFetch("/ai/feedback", {
        method: "POST",
        token: accessToken,
        body: JSON.stringify({ messageId, rating: 5, comment: "Helpful response" })
      }),
    onSuccess: () => setFeedbackBanner("Feedback recorded.")
  });

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim() || !accessToken || isStreaming) return;
    setErrorMsg(null);
    setFeedbackBanner(null);

    const userText = input.trim();
    setInput("");
    const tempAssistantId = `pending-${Date.now()}`;
    setTurns((prev) => [
      ...prev,
      { id: `user-${Date.now()}`, sender: "USER", text: userText },
      { id: tempAssistantId, sender: "ASSISTANT", text: "" }
    ]);
    setIsStreaming(true);

    try {
      await streamAiChat(
        accessToken,
        { conversationId, message: userText, promptVersion },
        (ev) => {
          if (ev.type === "token" && ev.token) {
            setTurns((prev) =>
              prev.map((t) => (t.id === tempAssistantId ? { ...t, text: t.text + ev.token } : t))
            );
          } else if (ev.type === "done") {
            if (ev.conversationId) setConversationId(ev.conversationId);
            setTurns((prev) =>
              prev.map((t) =>
                t.id === tempAssistantId
                  ? {
                      ...t,
                      id: ev.messageId ?? tempAssistantId,
                      citations: ev.citations,
                      pendingApproval: ev.pendingApproval
                    }
                  : t
              )
            );
          }
        }
      );
    } catch (err) {
      setErrorMsg(err instanceof ApiClientError ? err.message : "AI assistant unavailable.");
    } finally {
      setIsStreaming(false);
    }
  };

  return (
    <AppShell title="MediCore AI Assistant">
      <div className="mx-auto max-w-4xl space-y-4">
        <div className="flex items-start gap-3 rounded-2xl border border-[#14a3b8]/30 bg-[#e6f6f8] p-4 text-xs text-[#0e8496]">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            Clinical Safety Guardrail Active: MediCore AI provides administrative support, policy
            citations, and HITL-approved scheduling drafts only. It never issues medical diagnoses or
            treatment recommendations.
          </span>
        </div>

        {feedbackBanner ? <SuccessBanner message={feedbackBanner} /> : null}
        {errorMsg ? <ErrorState message={errorMsg} /> : null}

        <section className="rounded-2xl border border-slate-200 bg-white p-6">
          <div className="mb-4 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-[#14a3b8]" aria-hidden="true" />
              <h2 className="text-base font-semibold text-slate-900">Authorized Assistant</h2>
            </div>
            <select
              aria-label="Prompt version"
              value={promptVersion}
              onChange={(e) => setPromptVersion(e.target.value)}
              className="rounded-xl border border-slate-300 px-3 py-1.5 text-xs"
            >
              <option value="v1">Prompt v1 (Standard)</option>
              <option value="v2">Prompt v2 (Strict Citation)</option>
            </select>
          </div>

          <div className="min-h-[260px] space-y-4 rounded-xl border border-slate-100 bg-[#f8fbfc] p-4">
            {!turns.length ? (
              <p className="text-center text-sm text-slate-500">
                Ask about hospital SOPs, appointment scheduling drafts, or operational workflows.
              </p>
            ) : (
              turns.map((turn) => (
                <div
                  key={turn.id}
                  className={`rounded-xl p-3.5 text-sm ${
                    turn.sender === "USER"
                      ? "ml-auto max-w-xl bg-[#14a3b8] text-white"
                      : "mr-auto max-w-2xl border border-slate-200 bg-white text-slate-800"
                  }`}
                >
                  <p>{turn.text || (isStreaming ? "Thinking..." : "")}</p>

                  {turn.citations?.length ? (
                    <div className="mt-2 border-t border-slate-100 pt-2 text-xs text-slate-500">
                      <span className="font-semibold">Sources: </span>
                      {turn.citations.map((c) => `${c.title} (#${c.chunkIndex})`).join(", ")}
                    </div>
                  ) : null}

                  {turn.pendingApproval ? (
                    <AiApprovalCard
                      approval={turn.pendingApproval}
                      disabled={approvalMutation.isPending}
                      onDecision={(id, decision) => approvalMutation.mutate({ id, decision })}
                    />
                  ) : null}

                  {turn.sender === "ASSISTANT" && !turn.id.startsWith("pending-") ? (
                    <button
                      type="button"
                      onClick={() => feedbackMutation.mutate(turn.id)}
                      className="mt-2 inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-[#0e8496]"
                    >
                      <ThumbsUp className="h-3 w-3" aria-hidden="true" /> Helpful
                    </button>
                  ) : null}
                </div>
              ))
            )}
          </div>

          <form onSubmit={handleSend} className="mt-4 flex gap-3">
            <input
              aria-label="Ask MediCore Assistant"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask about triage SOP or request an appointment booking draft..."
              className="flex-1 rounded-full border border-slate-300 px-4 py-2.5 text-sm focus:border-[#14a3b8] focus:outline-none"
            />
            <button
              type="submit"
              disabled={isStreaming}
              className="rounded-full bg-[#14a3b8] px-6 py-2.5 text-sm font-semibold text-white transition hover:bg-[#0e8496] disabled:opacity-60"
            >
              {isStreaming ? "Streaming..." : "Send"}
            </button>
          </form>
        </section>
      </div>
    </AppShell>
  );
}
