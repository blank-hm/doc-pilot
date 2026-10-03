/**
 * 创建 pgvector 向量索引（幂等，可重复执行）。
 *
 * 为 document_chunks.embedding 建立 HNSW + 余弦距离算子类索引，
 * 使 vectorStore.ts 中 `1 - (embedding <=> $1::vector)` 的语义检索
 * 从全表线性扫描转为近似最近邻索引扫描。
 *
 * 前置：pgvector >= 0.5.0（HNSW 支持）。docker-compose 使用的
 * pgvector/pgvector:pg16 镜像已满足。
 *
 * 运行：
 *   pnpm --filter @doc-pilot/server db:index
 */
import { prisma } from "../db/client.js";

async function main(): Promise<void> {
  await prisma.$executeRawUnsafe(`CREATE EXTENSION IF NOT EXISTS vector`);

  console.log("creating HNSW index on document_chunks.embedding ...");
  await prisma.$executeRawUnsafe(
    `CREATE INDEX IF NOT EXISTS document_chunks_embedding_hnsw_idx
       ON document_chunks
       USING hnsw (embedding vector_cosine_ops)`
  );

  console.log("vector index ready (hnsw / vector_cosine_ops)");
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("create vector index failed:", err);
    process.exit(1);
  });
