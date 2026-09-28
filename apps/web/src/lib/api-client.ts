import type { ApiResponse, ProviderConfig } from "@doc-pilot/shared";

export interface LogEntry {
  id: number;
  time: string;
  level: string;
  module?: string;
  msg?: string;
  data?: Record<string, unknown>;
}

export interface LlmCall {
  id: number;
  ts: string;
  provider: string;
  model: string;
  operation: string;
  latencyMs: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  estimatedCostUsd: number;
  status: "success" | "error";
  conversationId?: string;
  error?: string;
  meta?: Record<string, unknown>;
}

export interface LlmStats {
  totalCalls: number;
  successCalls: number;
  errorCalls: number;
  totalTokens: number;
  totalCostUsd: number;
  avgLatencyMs: number;
}

const SERVER_URL = process.env.NEXT_PUBLIC_SERVER_URL || "http://localhost:4000";

async function request<T>(
  path: string,
  options?: RequestInit
): Promise<ApiResponse<T>> {
  const res = await fetch(`${SERVER_URL}${path}`, {
    headers: {
      "Content-Type": "application/json",
      ...options?.headers,
    },
    ...options,
  });

  if (!res.ok) {
    const error = await res.text();
    throw new Error(error || `Request failed: ${res.status}`);
  }

  return res.json();
}

export const apiClient = {
  // Knowledge Bases
  getKnowledgeBases: () => request("/api/knowledge-bases"),

  createKnowledgeBase: (data: { name: string; description?: string }) =>
    request("/api/knowledge-bases", {
      method: "POST",
      body: JSON.stringify(data),
    }),

  deleteKnowledgeBase: (id: string) =>
    request(`/api/knowledge-bases/${id}`, { method: "DELETE" }),

  // Documents
  getDocuments: (knowledgeBaseId: string) =>
    request(`/api/documents?knowledgeBaseId=${knowledgeBaseId}`),

  uploadDocument: (formData: FormData) =>
    fetch(`${SERVER_URL}/api/documents/upload`, {
      method: "POST",
      body: formData,
    }).then((res) => res.json()),

  deleteDocument: (id: string) =>
    request(`/api/documents/${id}`, { method: "DELETE" }),

  // Conversations
  getConversations: (knowledgeBaseId: string) =>
    request(`/api/chat/conversations?knowledgeBaseId=${knowledgeBaseId}`),

  createConversation: (knowledgeBaseId: string) =>
    request("/api/chat/conversations", {
      method: "POST",
      body: JSON.stringify({ knowledgeBaseId }),
    }),

  deleteConversation: (id: string) =>
    request(`/api/chat/conversations/${id}`, { method: "DELETE" }),

  // Messages
  getMessages: (conversationId: string) =>
    request(`/api/chat/conversations/${conversationId}/messages`),

  // Config
  getProviderConfig: () => request<ProviderConfig>("/api/config/provider"),

  switchProvider: (provider: string) =>
    request<ProviderConfig>("/api/config/provider", {
      method: "PUT",
      body: JSON.stringify({ provider }),
    }),

  // Logs
  getLogs: (limit = 200) =>
    request<LogEntry[]>(`/api/logs?limit=${limit}`),

  // LLM observability (call traces + aggregate stats)
  getLlmCalls: (limit = 100) =>
    request<{ calls: LlmCall[]; stats: LlmStats }>(
      `/api/logs/llm-calls?limit=${limit}`
    ),
};
