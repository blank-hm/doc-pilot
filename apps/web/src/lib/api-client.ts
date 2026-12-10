import type {
  ApiResponse,
  ProviderConfig,
  Message,
  EvalCase,
  CreateEvalCaseInput,
  EvalMetricsResponse,
  AuthResponse,
  AuthUser,
  AgentConversation,
  AgentMessage,
} from "@doc-pilot/shared";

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

// --- 检索评估类型 ---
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

// --- 切分策略 A/B 对比 ---
export interface StrategyAnalysis {
  strategy: "recursive" | "semantic";
  chunkCount: number;
  avgChunkSize: number;
  minChunkSize: number;
  maxChunkSize: number;
  avgTokens: number;
  avgSimilarity: number | null;
  minSimilarity: number | null;
  chunkSizes: number[];
  distribution: { range: string; count: number }[];
}

export interface SemanticDetail {
  sentences: string[];
  similarities: number[];
  splitPoints: number[];
}

export interface ChunkCompareResult {
  documentId: string;
  filename: string;
  totalChars: number;
  totalSentences: number;
  strategies: [StrategyAnalysis, StrategyAnalysis];
  semanticDetail: SemanticDetail | null;
}

// --- 文档分块类型 ---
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

/**
 * 后端服务基地址。供需要绕过通用 request 包装的场景（如 SSE 流式请求）
 * 复用，以统一 serverUrl 来源，避免各处重复读取环境变量。
 */
export { SERVER_URL };

/**
 * 登录态失效（401）时的统一处理：清除本地 token 并通知 authStore 登出，
 * 页面随之回退到登录页。
 */
export function handleUnauthorized() {
  if (typeof window === "undefined") return;
  localStorage.removeItem("auth_token");
  window.dispatchEvent(new Event("auth:unauthorized"));
}

async function request<T>(
  path: string,
  options?: RequestInit
): Promise<ApiResponse<T>> {
  // 从 localStorage 获取 token（如果存在）
  const token = typeof window !== "undefined" ? localStorage.getItem("auth_token") : null;

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(options?.headers as Record<string, string> || {}),
  };

  const res = await fetch(`${SERVER_URL}${path}`, {
    headers,
    ...options,
  });

  // 登录态失效：触发全局登出
  if (res.status === 401 && token) {
    handleUnauthorized();
  }

  if (!res.ok) {
    const errorText = await res.text();
    let message = errorText.trim() || `Request failed: ${res.status}`;
    try {
      const parsed = JSON.parse(errorText.trim());
      if (parsed?.error || parsed?.message) {
        message = parsed.error || parsed.message;
      }
    } catch {
      // 不是 JSON，使用原始文本
    }
    throw new Error(message);
  }

  return res.json();
}

export const apiClient = {
  // 知识库
  getKnowledgeBases: () => request("/api/knowledge-bases"),

  createKnowledgeBase: (data: { name: string; description?: string }) =>
    request("/api/knowledge-bases", {
      method: "POST",
      body: JSON.stringify(data),
    }),

  deleteKnowledgeBase: (id: string) =>
    request(`/api/knowledge-bases/${id}`, { method: "DELETE" }),

  // 文档
  getDocuments: (knowledgeBaseId: string) =>
    request(`/api/documents?knowledgeBaseId=${knowledgeBaseId}`),

  uploadDocument: async (formData: FormData) => {
    const token = typeof window !== "undefined" ? localStorage.getItem("auth_token") : null;
    const res = await fetch(`${SERVER_URL}/api/documents/upload`, {
      method: "POST",
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      body: formData,
    });

    if (res.status === 401) {
      handleUnauthorized();
    }

    if (!res.ok) {
      // 先读取文本（stream 只能读一次）
      const errorText = await res.text();
      let errorMsg = errorText.trim() || `上传失败：${res.status}`;
        
      try {
        // 尝试解析为 JSON 提取错误信息
        const errorData = JSON.parse(errorText.trim());
        if (errorData.error || errorData.message) {
          errorMsg = errorData.error || errorData.message;
        }
      } catch {
        // 不是 JSON，使用原始文本
      }
        
      throw new Error(errorMsg);
    }
    return res.json();
  },

  deleteDocument: (id: string) =>
    request(`/api/documents/${id}`, { method: "DELETE" }),

  // 对话
  getConversations: (knowledgeBaseId: string) =>
    request(`/api/chat/conversations?knowledgeBaseId=${knowledgeBaseId}`),

  createConversation: (knowledgeBaseId: string) =>
    request("/api/chat/conversations", {
      method: "POST",
      body: JSON.stringify({ knowledgeBaseId }),
    }),

  deleteConversation: (id: string) =>
    request(`/api/chat/conversations/${id}`, { method: "DELETE" }),

  // 消息
  getMessages: (conversationId: string) =>
    request<Message[]>(`/api/chat/conversations/${conversationId}/messages`),

  // 配置
  getProviderConfig: () => request<ProviderConfig>("/api/config/provider"),

  switchProvider: (provider: string) =>
    request<ProviderConfig>("/api/config/provider", {
      method: "PUT",
      body: JSON.stringify({ provider }),
    }),

  // 日志
  getLogs: (limit = 200) =>
    request<LogEntry[]>(`/api/logs?limit=${limit}`),

  // LLM 可观测性（调用 trace + 聚合统计）
  getLlmCalls: (limit = 100) =>
    request<{ calls: LlmCall[]; stats: LlmStats }>(
      `/api/logs/llm-calls?limit=${limit}`
    ),

  // 检索评估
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

  // 文档分块
  getDocumentChunks: (documentId: string) =>
    request<DocumentChunksResponse>(`/api/documents/${documentId}/chunks`),

  // 检索质量评估（golden set）
  getEvalCases: (knowledgeBaseId: string) =>
    request<EvalCase[]>(`/api/eval/cases?knowledgeBaseId=${knowledgeBaseId}`),

  createEvalCase: (input: CreateEvalCaseInput) =>
    request<EvalCase>("/api/eval/cases", {
      method: "POST",
      body: JSON.stringify(input),
    }),

  deleteEvalCase: (id: string) =>
    request(`/api/eval/cases/${id}`, { method: "DELETE" }),

  runEvalMetrics: (params: {
    knowledgeBaseId: string;
    topK?: number;
    judge?: boolean;
  }) =>
    request<EvalMetricsResponse>("/api/eval/metrics", {
      method: "POST",
      body: JSON.stringify(params),
    }),

  // 切分策略 A/B 对比
  compareChunkStrategies: (documentId: string) =>
    request<ChunkCompareResult>("/api/eval/chunk-compare", {
      method: "POST",
      body: JSON.stringify({ documentId }),
    }),

  // 消息反馈
  submitFeedback: (messageId: string, feedback: "positive" | "negative" | null, reason?: string) =>
    request(`/api/chat/messages/${messageId}/feedback`, {
      method: "PATCH",
      body: JSON.stringify({ feedback, reason }),
    }),

  getFeedbackStats: (knowledgeBaseId: string) =>
    request<{ total: number; positive: number; negative: number; noFeedback: number; satisfactionRate: number; reasonBreakdown: Record<string, number> }>(
      `/api/chat/feedback/stats?knowledgeBaseId=${knowledgeBaseId}`
    ),

  // --- 认证 ---
  login: (email: string, password: string) =>
    request<AuthResponse>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    }),

  register: (email: string, password: string, name: string) =>
    request<AuthResponse>("/api/auth/register", {
      method: "POST",
      body: JSON.stringify({ email, password, name }),
    }),

  getMe: () =>
    request<AuthUser>("/api/auth/me"),

  // --- Agent 对话 ---
  getAgentConversations: () =>
    request<AgentConversation[]>("/api/agent/conversations"),

  createAgentConversation: (title?: string) =>
    request<AgentConversation>("/api/agent/conversations", {
      method: "POST",
      body: JSON.stringify({ title }),
    }),

  deleteAgentConversation: (id: string) =>
    request(`/api/agent/conversations/${id}`, { method: "DELETE" }),

  getAgentMessages: (conversationId: string) =>
    request<AgentMessage[]>(`/api/agent/conversations/${conversationId}/messages`),
};
