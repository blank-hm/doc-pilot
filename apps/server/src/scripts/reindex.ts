/**
 * One-off re-indexing script.
 *
 * Re-embeds every existing document chunk with the current embedding backend
 * (see services/embeddingService.ts) and writes the vectors back. Use this
 * after changing the embedding model or the vector column dimension so that
 * stored document vectors stay consistent with query embeddings.
 *
 * Run:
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
