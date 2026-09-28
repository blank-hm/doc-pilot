import { prisma } from "../db/client.js";

export interface VectorSearchResult {
  id: string;
  documentId: string;
  content: string;
  chunkIndex: number;
  metadata: Record<string, unknown> | null;
  score: number;
}

export interface KeywordSearchResult {
  id: string;
  documentId: string;
  content: string;
  chunkIndex: number;
  metadata: Record<string, unknown> | null;
  /** Number of distinct query terms found in the chunk content. */
  matchCount: number;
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
 * Lexical (keyword) search over chunk content.
 *
 * Counts how many of the given terms appear as case-insensitive substrings of
 * each chunk and ranks by that count. Substring matching works for both Latin
 * words and CJK bigrams without needing a language-specific text-search parser.
 * `count(*)` is cast to int so Prisma returns a number instead of a BigInt.
 */
export async function searchKeyword(
  terms: string[],
  knowledgeBaseId: string,
  topK: number = 5
): Promise<KeywordSearchResult[]> {
  if (terms.length === 0) return [];

  return prisma.$queryRawUnsafe<KeywordSearchResult[]>(
    `SELECT * FROM (
      SELECT
        dc.id,
        dc.document_id AS "documentId",
        dc.content,
        dc.chunk_index AS "chunkIndex",
        dc.metadata,
        (
          SELECT count(*) FROM unnest($1::text[]) AS t(term)
          WHERE position(lower(t.term) IN lower(dc.content)) > 0
        )::int AS "matchCount"
      FROM document_chunks dc
      JOIN documents d ON dc.document_id = d.id
      WHERE d.knowledge_base_id = $2
    ) sub
    WHERE sub."matchCount" > 0
    ORDER BY sub."matchCount" DESC, sub."chunkIndex" ASC
    LIMIT $3`,
    terms,
    knowledgeBaseId,
    topK
  );
}

