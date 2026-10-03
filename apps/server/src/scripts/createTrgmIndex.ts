/**
 * 创建关键词（词法）检索索引（幂等，可重复执行）。
 *
 * 为 document_chunks.content 建立 pg_trgm GIN 索引，使 vectorStore.ts 中
 * `content ILIKE '%term%'` 的关键词检索从全库子串扫描转为三元组索引扫描。
 *
 * 前置：PostgreSQL 自带 pg_trgm 扩展（contrib），docker-compose 使用的
 * pgvector/pgvector:pg16 镜像基于官方 postgres，已包含该扩展。
 *
 * 运行：
 *   pnpm --filter @doc-pilot/server db:index:trgm
 */
import { prisma } from "../db/client.js";

async function main(): Promise<void> {
  await prisma.$executeRawUnsafe(`CREATE EXTENSION IF NOT EXISTS pg_trgm`);

  console.log("creating GIN trgm index on document_chunks.content ...");
  await prisma.$executeRawUnsafe(
    `CREATE INDEX IF NOT EXISTS document_chunks_content_trgm_idx
       ON document_chunks
       USING gin (content gin_trgm_ops)`
  );

  console.log("keyword index ready (gin / gin_trgm_ops)");
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("create trgm index failed:", err);
    process.exit(1);
  });
