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
  /** 在 chunk 内容中找到的不同查询词的数量。 */
  matchCount: number;
}

/**
 * 为文档 chunk 存储 embedding 向量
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
 * 使用余弦相似度检索相似的 chunk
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
 * 对 chunk 内容做词面（关键词）检索。
 *
 * 统计给定词元中有多少个以大小写不敏感的子串形式出现在每个 chunk 中，
 * 并按该数量排序。子串匹配对拉丁词和中日韩二元组都适用，无需针对特定语言的
 * 全文检索解析器。`count(*)` 被转换为 int，使 Prisma 返回 number 而非 BigInt。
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

