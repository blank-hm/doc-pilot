import { generateEmbedding } from "./embeddingService.js";
import {
  searchSimilar,
  searchKeyword,
  type VectorSearchResult,
  type KeywordSearchResult,
} from "../pipeline/vectorStore.js";
import { tokenizeQuery } from "../pipeline/tokenizer.js";
import { rrfFuse, computeCoverage, rerankScore } from "../pipeline/reranker.js";
import { TOP_K } from "@doc-pilot/shared";
import { prisma } from "../db/client.js";
import { createChildLogger } from "../lib/logger.js";

const log = createChildLogger("retrieval");

export interface RetrievalResult {
  chunkId: string;
  documentId: string;
  documentName: string;
  content: string;
  /** Final rerank score used for ordering. */
  score: number;
  // --- Hybrid retrieval diagnostics ---
  /** Cosine similarity (1 - distance) if the chunk was recalled by vector search. */
  vectorScore?: number;
  /** Number of query terms matched if recalled by keyword search. */
  keywordMatches?: number;
  /** Fraction of query terms present in the chunk content. */
  coverage?: number;
}

interface Candidate {
  id: string;
  documentId: string;
  content: string;
  vectorScore: number;
  keywordMatches: number;
}

/** Recall more than topK from each signal so fusion/rerank has room to work. */
const CANDIDATE_MULTIPLIER = 4;
const MIN_CANDIDATES = 20;

/**
 * Hybrid retrieval: vector (semantic) + keyword (lexical) recall, fused with
 * Reciprocal Rank Fusion and reranked by lexical coverage.
 *
 * Why hybrid: pure vector search misses exact terms / proper nouns, while pure
 * keyword search misses paraphrases. Fusing both by rank avoids having to
 * calibrate two incomparable score scales.
 */
export async function retrieveContext(
  query: string,
  knowledgeBaseId: string,
  topK: number = TOP_K
): Promise<RetrievalResult[]> {
  const candidateK = Math.max(topK * CANDIDATE_MULTIPLIER, MIN_CANDIDATES);
  log.info(
    { knowledgeBaseId, topK, candidateK, queryLength: query.length },
    "retrieving context (hybrid)"
  );

  const queryEmbedding = await generateEmbedding(query);
  const terms = tokenizeQuery(query);

  // Run both recalls in parallel
  const [vectorHits, keywordHits] = await Promise.all([
    searchSimilar(queryEmbedding, knowledgeBaseId, candidateK),
    terms.length > 0
      ? searchKeyword(terms, knowledgeBaseId, candidateK)
      : (Promise.resolve([]) as Promise<KeywordSearchResult[]>),
  ]);

  // Merge candidates by chunk id, keeping both signals
  const candidates = new Map<string, Candidate>();
  for (const v of vectorHits as VectorSearchResult[]) {
    candidates.set(v.id, {
      id: v.id,
      documentId: v.documentId,
      content: v.content,
      vectorScore: v.score,
      keywordMatches: 0,
    });
  }
  for (const k of keywordHits) {
    const existing = candidates.get(k.id);
    if (existing) {
      existing.keywordMatches = k.matchCount;
    } else {
      candidates.set(k.id, {
        id: k.id,
        documentId: k.documentId,
        content: k.content,
        vectorScore: 0,
        keywordMatches: k.matchCount,
      });
    }
  }

  if (candidates.size === 0) {
    log.info("no candidates found");
    return [];
  }

  // Fuse the two ranked lists (rank-based), then rerank by coverage
  const fused = rrfFuse([
    (vectorHits as VectorSearchResult[]).map((v) => v.id),
    keywordHits.map((k) => k.id),
  ]);

  const scored = Array.from(candidates.values()).map((cand) => {
    const rrf = fused.get(cand.id) ?? 0;
    const coverage = computeCoverage(cand.content, terms);
    return { cand, coverage, finalScore: rerankScore(rrf, coverage) };
  });
  scored.sort((a, b) => b.finalScore - a.finalScore);
  const top = scored.slice(0, topK);

  // Enrich with document names
  const documentIds = [...new Set(top.map((t) => t.cand.documentId))];
  const documents = await prisma.document.findMany({
    where: { id: { in: documentIds } },
    select: { id: true, filename: true },
  });
  const docMap = new Map(documents.map((d) => [d.id, d.filename]));

  const enriched: RetrievalResult[] = top.map(({ cand, coverage, finalScore }) => ({
    chunkId: cand.id,
    documentId: cand.documentId,
    documentName: docMap.get(cand.documentId) || "Unknown",
    content: cand.content,
    score: finalScore,
    vectorScore: cand.vectorScore,
    keywordMatches: cand.keywordMatches,
    coverage,
  }));

  log.info(
    {
      vectorHits: vectorHits.length,
      keywordHits: keywordHits.length,
      candidates: candidates.size,
      resultCount: enriched.length,
    },
    "hybrid retrieval complete"
  );
  return enriched;
}
