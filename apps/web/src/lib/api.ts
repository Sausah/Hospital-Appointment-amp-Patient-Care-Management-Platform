const API_BASE = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000/api/v1";
const ANALYTICS_BASE = process.env.NEXT_PUBLIC_ANALYTICS_URL ?? "http://localhost:8000/api/v1";

export class ApiClientError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string
  ) {
    super(message);
  }
}

export interface ApiEnvelope<T> {
  success: boolean;
  data: T;
  meta?: {
    page?: number;
    limit?: number;
    total?: number;
    totalPages?: number;
    correlationId?: string;
  };
  error?: {
    code: string;
    message: string;
  };
}

async function requestJson<T>(
  baseUrl: string,
  path: string,
  options: RequestInit & { token?: string | null } = {}
): Promise<ApiEnvelope<T>> {
  const { token, headers, ...rest } = options;
  const mergedHeaders = new Headers(headers);
  if (!mergedHeaders.has("Content-Type") && rest.body) {
    mergedHeaders.set("Content-Type", "application/json");
  }
  if (token) {
    mergedHeaders.set("Authorization", `Bearer ${token}`);
  }

  const res = await fetch(`${baseUrl}${path}`, {
    ...rest,
    headers: mergedHeaders
  });

  const payload = (await res.json().catch(() => ({}))) as ApiEnvelope<T> & {
    detail?: { code?: string; message?: string } | string;
  };

  if (!res.ok) {
    const code =
      payload.error?.code ??
      (typeof payload.detail === "object" ? payload.detail?.code : undefined) ??
      "HTTP_ERROR";
    const message =
      payload.error?.message ??
      (typeof payload.detail === "object"
        ? payload.detail?.message
        : typeof payload.detail === "string"
          ? payload.detail
          : undefined) ??
      `Request failed with status ${res.status}`;
    throw new ApiClientError(res.status, code, message);
  }

  return payload;
}

export function apiFetch<T>(
  path: string,
  options: RequestInit & { token?: string | null } = {}
): Promise<ApiEnvelope<T>> {
  return requestJson<T>(API_BASE, path, options);
}

export function analyticsFetch<T>(
  path: string,
  options: RequestInit & { token?: string | null } = {}
): Promise<ApiEnvelope<T>> {
  return requestJson<T>(ANALYTICS_BASE, path, options);
}

export interface StreamEvent {
  type: "token" | "done";
  token?: string;
  conversationId?: string;
  messageId?: string;
  citations?: Array<{
    documentId: string;
    title: string;
    source: string;
    chunkIndex: number;
    content: string;
    score: number;
  }>;
  pendingApproval?: {
    id: string;
    tool_name: string;
    tool_args: Record<string, unknown>;
    status: string;
  } | null;
}

export async function streamAiChat(
  token: string,
  body: { conversationId?: string; message: string; patientId?: string; promptVersion?: string },
  onEvent: (ev: StreamEvent) => void
): Promise<void> {
  const res = await fetch(`${ANALYTICS_BASE}/ai/chat/stream`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`
    },
    body: JSON.stringify(body)
  });

  if (!res.ok || !res.body) {
    throw new ApiClientError(res.status, "AI_STREAM_ERROR", "Unable to stream AI response");
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n\n");
    buffer = lines.pop() ?? "";
    for (const chunk of lines) {
      const dataLine = chunk.split("\n").find((l) => l.startsWith("data: "));
      if (!dataLine) continue;
      const parsed = JSON.parse(dataLine.slice(6)) as StreamEvent;
      onEvent(parsed);
    }
  }
}
