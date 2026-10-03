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
  promptText?: string;
  completionText?: string;
}

export interface LlmStats {
  totalCalls: number;
  successCalls: number;
  errorCalls: number;
  totalTokens: number;
  totalCostUsd: number;
  avgLatencyMs: number;
}

// --- Retrieval Evaluation Types ---
export interface EvalChunkResult {
  chunkId: string;
  documentId: string;
  documentName: string;
  content: string;
  chunkIndex: number;
  vectorScore: number;
  vectorRank: number | null;
  keywordMatches: number;
  keywordRank: number | null;
  rrfScore: number;
  coverage: number;
  finalScore: number;
  finalRank: number;
}

export interface EvalStrategyResult {
  strategy: "vector" | "keyword" | "hybrid";
  chunks: EvalChunkResult[];
  totalCandidates: number;
}

export interface EvalRetrievalResponse {
  query: string;
  terms: string[];
  termsCount: number;
  knowledgeBaseId: string;
  topK: number;
  strategy?: string;
  latencyMs: number;
  config: { rrfK: number; coverageBonus: number; candidateK: number };
  stats: {
    vectorCandidates: number;
    keywordCandidates: number;
    totalCandidates: number;
    overlapCount: number;
  };
  chunks?: EvalChunkResult[];
  strategies?: EvalStrategyResult[];
}

// --- Document Chunks Types ---
export interface ChunkDetail {
  id: string;
  chunkIndex: number;
  content: string;
  charCount: number;
  tokenEstimate: number;
  hasEmbedding: boolean;
  metadata: Record<string, unknown> | null;
  createdAt: string;
}

export interface ChunkStats {
  totalChunks: number;
  totalChars: number;
  avgChars: number;
  maxChars: number;
  minChars: number;
  totalTokens: number;
  avgTokens: number;
  embeddedCount: number;
  embeddingCoverage: number;
  distribution: { range: string; count: number }[];
}

export interface DocumentChunksResponse {
  document: {
    id: string;
    filename: string;
    fileType: string;
    fileSize: number;
    status: string;
    chunkCount: number;
  };
  chunks: ChunkDetail[];
  stats: ChunkStats;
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

  // Retrieval evaluation
  evalRetrieval: (params: {
    query: string;
    knowledgeBaseId: string;
    topK?: number;
    strategy?: "vector" | "keyword" | "hybrid" | "compare";
  }) => {
    const searchParams = new URLSearchParams({
      query: params.query,
      knowledgeBaseId: params.knowledgeBaseId,
      topK: String(params.topK ?? 5),
      strategy: params.strategy ?? "compare",
    });
    return request<EvalRetrievalResponse>(
      `/api/eval/retrieval?${searchParams.toString()}`
    );
  },

  // Document chunks
  getDocumentChunks: (documentId: string) =>
    request<DocumentChunksResponse>(`/api/documents/${documentId}/chunks`),

  // Message feedback
  submitFeedback: (messageId: string, feedback: "positive" | "negative" | null, reason?: string) =>
    request(`/api/chat/messages/${messageId}/feedback`, {
      method: "PATCH",
      body: JSON.stringify({ feedback, reason }),
    }),

  getFeedbackStats: (knowledgeBaseId: string) =>
    request<{ total: number; positive: number; negative: number; noFeedback: number; satisfactionRate: number; reasonBreakdown: Record<string, number> }>(
      `/api/chat/feedback/stats?knowledgeBaseId=${knowledgeBaseId}`
    ),
};
