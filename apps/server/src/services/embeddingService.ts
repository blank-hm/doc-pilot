import OpenAI from "openai";
import { withRetry } from "../lib/retry.js";
import { createChildLogger } from "../lib/logger.js";

const log = createChildLogger("embedding");

/**
 * Embedding is intentionally DECOUPLED from the active chat provider.
 *
 * Document indexing and query retrieval MUST share a single embedding space,
 * otherwise cosine similarity against stored vectors becomes meaningless as
 * soon as the chat provider is switched (each provider historically used a
 * different embedding model/space). So embeddings are driven solely by the
 * EMBEDDING_* env vars — defaulting to SiliconFlow BAAI/bge-m3 (1024-dim),
 * which matches the `vector(1024)` column in the Prisma schema.
 *
 * Switching the chat provider (DeepSeek / Gemini / SiliconFlow) never changes
 * the embedding backend, so existing document vectors stay valid.
 */
const EMBEDDING_BASE_URL =
  process.env.EMBEDDING_BASE_URL || "https://api.siliconflow.cn/v1";
const EMBEDDING_MODEL = process.env.EMBEDDING_MODEL || "BAAI/bge-m3";
const BATCH_SIZE = Number(process.env.EMBEDDING_BATCH_SIZE) || 20;

// Retries are handled explicitly by withRetry() for consistent logging/control
const client = new OpenAI({
  apiKey: process.env.EMBEDDING_API_KEY,
  baseURL: EMBEDDING_BASE_URL,
  maxRetries: 0,
});

/** The embedding model currently in use (for logging / diagnostics). */
export function getEmbeddingModel(): string {
  return EMBEDDING_MODEL;
}

async function embedBatch(input: string[]): Promise<number[][]> {
  const response = await withRetry(
    () => client.embeddings.create({ model: EMBEDDING_MODEL, input }),
    { context: "embedding.embedBatch" }
  );
  // Preserve input order regardless of the order the API returns items in.
  const sorted = response.data.sort((a, b) => a.index - b.index);
  return sorted.map((item) => item.embedding);
}

/**
 * Generate embedding for a single text.
 */
export async function generateEmbedding(text: string): Promise<number[]> {
  const [vector] = await embedBatch([text.trim()]);
  return vector;
}

/**
 * Generate embeddings for multiple texts in batch.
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
