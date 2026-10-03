import { prisma } from "../db/client.js";
import type { Prisma } from "../generated/prisma/client.js";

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
 * 在单个事务内批量写入多个 chunk 的 embedding。
 *
 * 用一条 `UPDATE ... FROM unnest(...)` 完成全部写入，避免逐条 UPDATE 产生的
 * N 次数据库往返；须在调用方开启的事务中执行，以保证与 chunk 插入的原子性。
 * ids 与 embeddings 需一一对应。
 */
export async function storeEmbeddingsBatch(
  tx: Prisma.TransactionClient,
  ids: string[],
  embeddings: number[][]
): Promise<void> {
  if (ids.length === 0) return;
  const vectors = embeddings.map((e) => `[${e.join(",")}]`);
  await tx.$executeRawUnsafe(
    `UPDATE document_chunks AS dc
     SET embedding = v.vec::vector
     FROM unnest($1::text[], $2::text[]) AS v(id, vec)
     WHERE dc.id = v.id`,
    ids,
    vectors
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
 * 并按该数量排序。使用 `content ILIKE '%term%'` 而非 `position()`，以便命中
 * document_chunks.content 上的 pg_trgm GIN 索引（见 scripts/createTrgmIndex.ts），
 * 避免对全库 chunk 做逐词子串扫描。子串匹配对拉丁词和中日韩二元组都适用，
 * 无需针对特定语言的全文检索解析器。
 *
 * 词元中的 LIKE 元字符（\ % _）会被转义，以保持字面子串语义（tokenizer 的
 * 拉丁词元可能含下划线）。聚合仅按 chunk id 分组，再 join 回表取其余列，
 * 从而避免对 json/metadata 列分组。`count(*)` 转为 int，使 Prisma 返回 number。
 */
export async function searchKeyword(
  terms: string[],
  knowledgeBaseId: string,
  topK: number = 5
): Promise<KeywordSearchResult[]> {
  if (terms.length === 0) return [];

  // 转义 LIKE 元字符，保证下划线等按字面匹配而非通配
  const likeTerms = terms.map((t) => t.replace(/[\\%_]/g, "\\$&"));

  return prisma.$queryRawUnsafe<KeywordSearchResult[]>(
    `SELECT
       dc.id,
       dc.document_id AS "documentId",
       dc.content,
       dc.chunk_index AS "chunkIndex",
       dc.metadata,
       m."matchCount"
     FROM (
       SELECT dc2.id AS id, count(*)::int AS "matchCount"
       FROM unnest($1::text[]) AS t(term)
       JOIN document_chunks dc2 ON dc2.content ILIKE '%' || t.term || '%'
       JOIN documents d2 ON d2.id = dc2.document_id
       WHERE d2.knowledge_base_id = $2
       GROUP BY dc2.id
     ) m
     JOIN document_chunks dc ON dc.id = m.id
     ORDER BY m."matchCount" DESC, dc.chunk_index ASC
     LIMIT $3`,
    likeTerms,
    knowledgeBaseId,
    topK
  );
}

