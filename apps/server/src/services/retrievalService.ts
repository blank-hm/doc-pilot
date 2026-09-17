import { generateEmbedding } from "./embeddingService.js";
import { searchSimilar, type VectorSearchResult } from "../pipeline/vectorStore.js";
import { TOP_K } from "@knowledge-chat/shared";
import { prisma } from "../db/client.js";

export interface RetrievalResult {
  chunkId: string;
  documentId: string;
  documentName: string;
  content: string;
  score: number;
}

/**
 * Retrieve relevant document chunks for a given query
 */
export async function retrieveContext(
  query: string,
  knowledgeBaseId: string,
  topK: number = TOP_K
): Promise<RetrievalResult[]> {
  // 1. Generate embedding for the query
  const queryEmbedding = await generateEmbedding(query);

  // 2. Search for similar chunks
  const results: VectorSearchResult[] = await searchSimilar(
    queryEmbedding,
    knowledgeBaseId,
    topK
  );

  // 3. Enrich with document names
  const documentIds = [...new Set(results.map((r) => r.documentId))];
  const documents = await prisma.document.findMany({
    where: { id: { in: documentIds } },
    select: { id: true, filename: true },
  });

  const docMap = new Map(documents.map((d) => [d.id, d.filename]));

  return results.map((r) => ({
    chunkId: r.id,
    documentId: r.documentId,
    documentName: docMap.get(r.documentId) || "Unknown",
    content: r.content,
    score: r.score,
  }));
}
