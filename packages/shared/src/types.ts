import type { SplitStrategy } from "./constants.js";

// ============================================================
// Doc Pilot - 共享类型定义
// ============================================================

// --- 知识库 ---
export interface KnowledgeBase {
  id: string;
  name: string;
  description: string | null;
  createdAt: string;
}

export interface CreateKnowledgeBaseInput {
  name: string;
  description?: string;
}

// --- 文档 ---
export type DocumentStatus = "processing" | "ready" | "failed";

export interface Document {
  id: string;
  knowledgeBaseId: string;
  filename: string;
  fileType: string;
  fileSize: number;
  status: DocumentStatus;
  errorMessage?: string | null;
  splitStrategy: SplitStrategy;
  chunkCount: number;
  createdAt: string;
}

// --- 文档分块 ---
export interface DocumentChunk {
  id: string;
  documentId: string;
  content: string;
  chunkIndex: number;
  metadata: Record<string, unknown> | null;
}

// --- 对话 ---
export interface Conversation {
  id: string;
  knowledgeBaseId: string;
  title: string;
  createdAt: string;
}

// --- 消息 ---
export type MessageRole = "user" | "assistant" | "error";

export interface MessageSource {
  chunkId: string;
  documentId: string;
  documentName: string;
  content: string;
  score: number;
}

export interface Message {
  id: string;
  conversationId: string;
  role: MessageRole;
  content: string;
  sources: MessageSource[] | null;
  tokenUsage: number | null;
  feedback?: "positive" | "negative" | null;
  feedbackReason?: string | null;
  createdAt: string;
}

// --- 聊天 ---
export interface ChatRequest {
  conversationId: string;
  message: string;
}

export interface ChatStreamChunk {
  type: "token" | "sources" | "done" | "error";
  content?: string;
  sources?: MessageSource[];
  error?: string;
}

// --- API 响应 ---
export interface ApiResponse<T> {
  success: boolean;
  data: T;
  error?: string;
}

// --- Provider 配置 ---
export type ProviderName = "deepseek" | "gemini" | "siliconflow";

export interface ProviderInfo {
  name: string;
  displayName: string;
  chatModel?: string;
  embeddingModel?: string;
}

export interface ProviderConfig {
  activeProvider: ProviderInfo;
  availableProviders: ProviderInfo[];
}

// --- 检索质量评估（golden set）---

/** 一条评估用例：问题 + 人工标注的相关 ground truth。 */
export interface EvalCase {
  id: string;
  knowledgeBaseId: string;
  question: string;
  /** 期望命中的相关 chunk id（chunk 级标注，可计算 chunk 级 Recall）。 */
  expectedChunkIds: string[];
  /** 期望命中的相关 document id（doc 级标注，用于 Recall 兜底与相关性判定）。 */
  expectedDocumentIds: string[];
  note: string | null;
  createdAt: string;
}

export interface CreateEvalCaseInput {
  knowledgeBaseId: string;
  question: string;
  expectedChunkIds?: string[];
  expectedDocumentIds?: string[];
  note?: string;
}

/** 单个用例在 Top-K 排名列表上的检索指标（二元相关性）。 */
export interface RankingMetrics {
  k: number;
  /** Top-K 中相关项占比。 */
  precisionAtK: number;
  /** 召回率；chunk 级标注按 chunk 计，否则按 doc 计；无标注时为 null。 */
  recallAtK: number | null;
  /** Recall 的计算口径。 */
  recallBasis: "chunk" | "document" | null;
  /** Top-K 内是否至少命中一个相关项（0/1）。 */
  hitAtK: number;
  /** 平均倒数排名：首个相关项排名的倒数。 */
  mrr: number;
  /** 归一化折损累积增益（二元相关性）。 */
  ndcgAtK: number;
  /** Top-K 内命中的相关项数量。 */
  relevantRetrieved: number;
}

/** 跨用例聚合后的平均指标。 */
export interface AggregateMetrics {
  caseCount: number;
  precisionAtK: number;
  recallAtK: number | null;
  mrr: number;
  ndcgAtK: number;
  hitAtK: number;
}

/** 单用例评估结果（含可选的 LLM-as-judge 打分）。 */
export interface EvalCaseResult {
  caseId: string;
  question: string;
  metrics: RankingMetrics;
  /** LLM 评审的上下文充分性得分（0-1）；未启用评审时为 null。 */
  judgeScore: number | null;
  judgeReason?: string;
  retrievedCount: number;
}

export interface EvalMetricsResponse {
  knowledgeBaseId: string;
  topK: number;
  caseCount: number;
  judged: boolean;
  aggregate: AggregateMetrics;
  results: EvalCaseResult[];
}

// --- 用户认证 ---
export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: string;
  createdAt?: string;
}

export interface AuthResponse {
  token: string;
  user: AuthUser;
}

export interface LoginInput {
  email: string;
  password: string;
}

export interface RegisterInput {
  email: string;
  password: string;
  name: string;
}

// --- Agent 对话 ---
export interface AgentConversation {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
}

export interface AgentMessage {
  id: string;
  role: "user" | "assistant" | "tool";
  content: string;
  toolCalls?: AgentToolCall[] | null;
  toolCallId?: string | null;
  createdAt: string;
}

export interface AgentToolCall {
  id: string;
  type: "function";
  function: {
    name: string;
    arguments: string;
  };
}

export interface ToolCallResult {
  toolName: string;
  args: Record<string, unknown>;
  result: string;
  duration: number;
}
