import OpenAI from "openai";
import { withRetry } from "../lib/retry.js";
import { createChildLogger } from "../lib/logger.js";

const log = createChildLogger("embedding");

/**
 * Embedding 有意与当前对话 provider 解耦。
 *
 * 文档索引与查询检索必须共享同一个 embedding 空间，否则一旦切换对话
 * provider，与已存向量的余弦相似度就会失去意义（各 provider 历史上使用
 * 不同的 embedding 模型/空间）。因此 embedding 完全由 EMBEDDING_* 环境变量
 * 驱动 —— 默认使用 SiliconFlow BAAI/bge-m3（1024 维），与 Prisma schema 中的
 * `vector(1024)` 列相匹配。
 *
 * 切换对话 provider（DeepSeek / Gemini / SiliconFlow）绝不会改变 embedding
 * 后端，因此已存的文档向量始终有效。
 */
const EMBEDDING_BASE_URL =
  process.env.EMBEDDING_BASE_URL || "https://api.siliconflow.cn/v1";
const EMBEDDING_MODEL = process.env.EMBEDDING_MODEL || "BAAI/bge-m3";
const BATCH_SIZE = Number(process.env.EMBEDDING_BATCH_SIZE) || 20;

// 重试由 withRetry() 显式处理，以保证一致的日志/控制
const client = new OpenAI({
  apiKey: process.env.EMBEDDING_API_KEY,
  baseURL: EMBEDDING_BASE_URL,
  maxRetries: 0,
});

/** 当前使用的 embedding 模型（用于日志/诊断）。 */
export function getEmbeddingModel(): string {
  return EMBEDDING_MODEL;
}

async function embedBatch(input: string[]): Promise<number[][]> {
  const response = await withRetry(
    () => client.embeddings.create({ model: EMBEDDING_MODEL, input }),
    { context: "embedding.embedBatch" }
  );
  // 无论 API 以何种顺序返回条目，都保持输入顺序不变。
  const sorted = response.data.sort((a, b) => a.index - b.index);
  return sorted.map((item) => item.embedding);
}

/**
 * 为单条文本生成 embedding。
 */
export async function generateEmbedding(text: string): Promise<number[]> {
  const [vector] = await embedBatch([text.trim()]);
  return vector;
}

/**
 * 批量为多条文本生成 embedding。
 */
export async function generateEmbeddings(
  texts: string[]
): Promise<number[][]> {
  const results: number[][] = [];

  for (let i = 0; i < texts.length; i += BATCH_SIZE) {
    const batch = texts.slice(i, i + BATCH_SIZE).map((t) => t.trim());
    const vectors = await embedBatch(batch);
    results.push(...vectors);
  }

  log.debug(
    { model: EMBEDDING_MODEL, count: results.length },
    "embeddings generated"
  );
  return results;
}
