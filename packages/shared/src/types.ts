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
