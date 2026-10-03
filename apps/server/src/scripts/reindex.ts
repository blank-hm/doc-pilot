/**
 * 一次性重建索引脚本。
 *
 * 使用当前 embedding 后端（见 services/embeddingService.ts）为每个已存的文档
 * chunk 重新生成 embedding 并写回向量。在更换 embedding 模型或向量列维度之后
 * 使用，以使已存的文档向量与查询 embedding 保持一致。
 *
 * 运行：
 *   pnpm --filter @doc-pilot/server exec dotenv -e ../../.env -- tsx src/scripts/reindex.ts
 */
import { prisma } from "../db/client.js";
import { generateEmbeddings, getEmbeddingModel } from "../services/embeddingService.js";
import { storeEmbedding } from "../pipeline/vectorStore.js";

const BATCH_SIZE = 20;

async function main(): Promise<void> {
  const model = getEmbeddingModel();
  const chunks = await prisma.documentChunk.findMany({
    select: { id: true, content: true },
    orderBy: { createdAt: "asc" },
  });

  console.log(`re-indexing ${chunks.length} chunks with model "${model}"`);

  for (let i = 0; i < chunks.length; i += BATCH_SIZE) {
    const slice = chunks.slice(i, i + BATCH_SIZE);
    const vectors = await generateEmbeddings(slice.map((c) => c.content));

    if (vectors.length !== slice.length) {
      throw new Error(
        `embedding count mismatch: got ${vectors.length}, expected ${slice.length}`
      );
    }

    for (let j = 0; j < slice.length; j++) {
      await storeEmbedding(slice[j].id, vectors[j]);
    }

    console.log(`  embedded ${Math.min(i + BATCH_SIZE, chunks.length)}/${chunks.length}`);
  }

  const rows = await prisma.$queryRawUnsafe<{ n: bigint }[]>(
    `SELECT count(*)::bigint AS n FROM document_chunks WHERE embedding IS NOT NULL`
  );
  const done = rows[0]?.n ?? -1;

  console.log(`re-index complete. model="${model}" chunks_with_embedding=${done}`);
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("re-index failed:", err);
    process.exit(1);
  });
