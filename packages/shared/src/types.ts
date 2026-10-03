// ============================================================
// Doc Pilot - Shared Types
// ============================================================

// --- Knowledge Base ---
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

// --- Document ---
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

// --- Document Chunk ---
export interface DocumentChunk {
  id: string;
  documentId: string;
  content: string;
  chunkIndex: number;
  metadata: Record<string, unknown> | null;
}

// --- Conversation ---
export interface Conversation {
  id: string;
  knowledgeBaseId: string;
  title: string;
  createdAt: string;
}

// --- Message ---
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

// --- Chat ---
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

// --- API Response ---
export interface ApiResponse<T> {
  success: boolean;
  data: T;
  error?: string;
}

// --- Provider Config ---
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
