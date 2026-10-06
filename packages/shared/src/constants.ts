export const APP_NAME = "Doc Pilot";

export const DOCUMENT_STATUS = {
  PROCESSING: "processing",
  READY: "ready",
  FAILED: "failed",
} as const;

export const MESSAGE_ROLE = {
  USER: "user",
  ASSISTANT: "assistant",
} as const;

export const CHUNK_SIZE = 500;
export const CHUNK_OVERLAP = 50;
export const TOP_K = 5;
export const MAX_HISTORY = 5;

/** 文档切分策略 */
export const SPLIT_STRATEGIES = {
  /** 递归字符切分（默认）：按分隔符优先级递归 */
  RECURSIVE: "recursive",
  /** 语义切分：在 embedding 相似度骤降处切分 */
  SEMANTIC: "semantic",
} as const;

export type SplitStrategy = (typeof SPLIT_STRATEGIES)[keyof typeof SPLIT_STRATEGIES];

export const SUPPORTED_FILE_TYPES = [
  "application/pdf",
  "text/markdown",
  "text/plain",
] as const;

export const MAX_FILE_SIZE = 10 * 1024 * 1024; // 上限 10MB
