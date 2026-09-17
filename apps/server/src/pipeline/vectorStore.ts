import { prisma } from "../db/client.js";

export interface VectorSearchResult {
  id: string;
  documentId: string;
  content: string;
  chunkIndex: number;
  metadata: Record<string, unknown> | null;
  score: number;
}

/**
 * Store embedding vector for a document chunk
 */
export async function storeEmbedding(
  chunkId: string,
  embedding: number[]
): Promise<void> {
  await prisma.$executeRawUnsafe(
    `UPDATE document_chunks SET embedding = $1::vector WHERE id = $2`,
    `[${embedding.join(",")}]`,
    chunkId
  );
}

/**
 * Search for similar chunks using cosine similarity
 */
export async function searchSimilar(
  embedding: number[],
  knowledgeBaseId: string,
  topK: number = 5
): Promise<VectorSearchResult[]> {
  const results = await prisma.$queryRawUnsafe<VectorSearchResult[]>(
    `SELECT
      dc.id,
      dc.document_id as "documentId",
      dc.content,
      dc.chunk_index as "chunkIndex",
      dc.metadata,
      1 - (dc.embedding <=> $1::vector) as score
    FROM document_chunks dc
    JOIN documents d ON dc.document_id = d.id
    WHERE d.knowledge_base_id = $2
      AND dc.embedding IS NOT NULL
    ORDER BY dc.embedding <=> $1::vector
    LIMIT $3`,
    `[${embedding.join(",")}]`,
    knowledgeBaseId,
    topK
  );

  return results;
}

/**
 * Initialize pgvector extension
 */
export async function initVectorExtension(): Promise<void> {
  await prisma.$executeRawUnsafe(
    `CREATE EXTENSION IF NOT EXISTS vector`
  );
}
