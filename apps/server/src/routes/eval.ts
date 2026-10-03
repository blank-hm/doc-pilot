import { Hono } from "hono";
import { generateEmbedding } from "../services/embeddingService.js";
import {
  searchSimilar,
  searchKeyword,
  type VectorSearchResult,
  type KeywordSearchResult,
} from "../pipeline/vectorStore.js";
import { tokenizeQuery } from "../pipeline/tokenizer.js";
import { rrfFuse, computeCoverage, rerankScore, RRF_K, COVERAGE_BONUS } from "../pipeline/reranker.js";
import { TOP_K } from "@doc-pilot/shared";
import { prisma } from "../db/client.js";
import { createChildLogger } from "../lib/logger.js";

const log = createChildLogger("eval");

const evalRoutes = new Hono();

/** Individual chunk result with full retrieval diagnostics */
interface EvalChunkResult {
  chunkId: string;
  documentId: string;
  documentName: string;
  content: string;
  chunkIndex: number;
  // Scores
  vectorScore: number;
  vectorRank: number | null;
  keywordMatches: number;
  keywordRank: number | null;
  rrfScore: number;
  coverage: number;
  finalScore: number;
  finalRank: number;
}

/** Strategy comparison result */
interface StrategyResult {
  strategy: "vector" | "keyword" | "hybrid";
  chunks: EvalChunkResult[];
  totalCandidates: number;
}

/**
 * GET /api/eval/retrieval
 *
 * Query params:
 *   - query (required): the search query to evaluate
 *   - knowledgeBaseId (required): target knowledge base
 *   - topK (optional, default 5): number of results to return
 *   - strategy (optional, default "hybrid"): "vector" | "keyword" | "hybrid" | "compare"
 *     "compare" returns results from all three strategies side by side.
 *
 * Returns full retrieval diagnostics including per-chunk scores at each stage.
 */
evalRoutes.get("/retrieval", async (c) => {
  const query = c.req.query("query");
  const knowledgeBaseId = c.req.query("knowledgeBaseId");
  const topK = parseInt(c.req.query("topK") || String(TOP_K), 10);
  const strategy = c.req.query("strategy") || "hybrid";

  if (!query || !knowledgeBaseId) {
    return c.json(
      { success: false, error: "query and knowledgeBaseId are required" },
      400
    );
  }

  log.info({ query, knowledgeBaseId, topK, strategy }, "eval retrieval request");

  try {
    const startTime = Date.now();

    // Tokenize and embed in parallel
    const terms = tokenizeQuery(query);
    const queryEmbedding = await generateEmbedding(query);

    const candidateK = Math.max(topK * 4, 20);

    // Run both recalls in parallel
    const [vectorHits, keywordHits] = await Promise.all([
      searchSimilar(queryEmbedding, knowledgeBaseId, candidateK),
      terms.length > 0
        ? searchKeyword(terms, knowledgeBaseId, candidateK)
        : (Promise.resolve([]) as Promise<KeywordSearchResult[]>),
    ]);

    // Build rank maps for each strategy
    const vectorRankMap = new Map<string, number>();
    (vectorHits as VectorSearchResult[]).forEach((v, i) => vectorRankMap.set(v.id, i));

    const keywordRankMap = new Map<string, number>();
    keywordHits.forEach((k, i) => keywordRankMap.set(k.id, i));

    // Merge all candidates
    const candidates = new Map<
      string,
      {
        id: string;
        documentId: string;
        content: string;
        chunkIndex: number;
        vectorScore: number;
        keywordMatches: number;
      }
    >();

    for (const v of vectorHits as VectorSearchResult[]) {
      candidates.set(v.id, {
        id: v.id,
        documentId: v.documentId,
        content: v.content,
        chunkIndex: v.chunkIndex,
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
          chunkIndex: k.chunkIndex,
          vectorScore: 0,
          keywordMatches: k.matchCount,
        });
      }
    }

    // RRF fusion
    const fused = rrfFuse([
      (vectorHits as VectorSearchResult[]).map((v) => v.id),
      keywordHits.map((k) => k.id),
    ]);

    // Compute coverage and final scores for all candidates
    const allScored = Array.from(candidates.values()).map((cand) => {
      const rrf = fused.get(cand.id) ?? 0;
      const coverage = computeCoverage(cand.content, terms);
      const finalScore = rerankScore(rrf, coverage);
      return { cand, rrf, coverage, finalScore };
    });
    allScored.sort((a, b) => b.finalScore - a.finalScore);

    // Enrich with document names
    const documentIds = [...new Set(allScored.map((s) => s.cand.documentId))];
    const documents = await prisma.document.findMany({
      where: { id: { in: documentIds } },
      select: { id: true, filename: true },
    });
    const docMap = new Map(documents.map((d) => [d.id, d.filename]));

    // Build full eval results
    const buildChunkResult = (
      item: (typeof allScored)[number],
      rank: number
    ): EvalChunkResult => ({
      chunkId: item.cand.id,
      documentId: item.cand.documentId,
      documentName: docMap.get(item.cand.documentId) || "Unknown",
      content: item.cand.content,
      chunkIndex: item.cand.chunkIndex,
      vectorScore: item.cand.vectorScore,
      vectorRank: vectorRankMap.has(item.cand.id) ? vectorRankMap.get(item.cand.id)! : null,
      keywordMatches: item.cand.keywordMatches,
      keywordRank: keywordRankMap.has(item.cand.id) ? keywordRankMap.get(item.cand.id)! : null,
      rrfScore: item.rrf,
      coverage: item.coverage,
      finalScore: item.finalScore,
      finalRank: rank,
    });

    const latencyMs = Date.now() - startTime;

    if (strategy === "compare") {
      // Return results from all three strategies
      const vectorOnly = (vectorHits as VectorSearchResult[])
        .slice(0, topK)
        .map((v, i) => {
          const scored = allScored.find((s) => s.cand.id === v.id);
          return {
            chunkId: v.id,
            documentId: v.documentId,
            documentName: docMap.get(v.documentId) || "Unknown",
            content: v.content,
            chunkIndex: v.chunkIndex,
            vectorScore: v.score,
            vectorRank: i,
            keywordMatches: scored?.cand.keywordMatches ?? 0,
            keywordRank: keywordRankMap.get(v.id) ?? null,
            rrfScore: scored?.rrf ?? 0,
            coverage: scored?.coverage ?? 0,
            finalScore: v.score,
            finalRank: i,
          } as EvalChunkResult;
        });

      const keywordOnly = keywordHits.slice(0, topK).map((k, i) => {
        const scored = allScored.find((s) => s.cand.id === k.id);
        return {
          chunkId: k.id,
          documentId: k.documentId,
          documentName: docMap.get(k.documentId) || "Unknown",
          content: k.content,
          chunkIndex: k.chunkIndex,
          vectorScore: scored?.cand.vectorScore ?? 0,
          vectorRank: vectorRankMap.get(k.id) ?? null,
          keywordMatches: k.matchCount,
          keywordRank: i,
          rrfScore: scored?.rrf ?? 0,
          coverage: scored?.coverage ?? 0,
          finalScore: k.matchCount / Math.max(terms.length, 1),
          finalRank: i,
        } as EvalChunkResult;
      });

      const hybrid = allScored.slice(0, topK).map((item, i) => buildChunkResult(item, i));

      return c.json({
        success: true,
        data: {
          query,
          terms,
          termsCount: terms.length,
          knowledgeBaseId,
          topK,
          latencyMs,
          config: { rrfK: RRF_K, coverageBonus: COVERAGE_BONUS, candidateK },
          stats: {
            vectorCandidates: vectorHits.length,
            keywordCandidates: keywordHits.length,
            totalCandidates: candidates.size,
            overlapCount: (vectorHits as VectorSearchResult[]).filter((v) =>
              keywordRankMap.has(v.id)
            ).length,
          },
          strategies: [
            { strategy: "vector", chunks: vectorOnly, totalCandidates: vectorHits.length },
            { strategy: "keyword", chunks: keywordOnly, totalCandidates: keywordHits.length },
            { strategy: "hybrid", chunks: hybrid, totalCandidates: candidates.size },
          ] as StrategyResult[],
        },
      });
    }

    // Single strategy mode
    let chunks: EvalChunkResult[];

    if (strategy === "vector") {
      chunks = (vectorHits as VectorSearchResult[])
        .slice(0, topK)
        .map((v, i) => {
          const scored = allScored.find((s) => s.cand.id === v.id);
          return buildChunkResult(scored!, i);
        })
        .filter(Boolean);
    } else if (strategy === "keyword") {
      chunks = keywordHits.slice(0, topK).map((k, i) => {
        const scored = allScored.find((s) => s.cand.id === k.id);
        return scored ? buildChunkResult(scored, i) : null;
      }).filter(Boolean) as EvalChunkResult[];
    } else {
      // hybrid (default)
      chunks = allScored.slice(0, topK).map((item, i) => buildChunkResult(item, i));
    }

    return c.json({
      success: true,
      data: {
        query,
        terms,
        termsCount: terms.length,
        knowledgeBaseId,
        topK,
        strategy,
        latencyMs,
        config: { rrfK: RRF_K, coverageBonus: COVERAGE_BONUS, candidateK },
        stats: {
          vectorCandidates: vectorHits.length,
          keywordCandidates: keywordHits.length,
          totalCandidates: candidates.size,
          overlapCount: (vectorHits as VectorSearchResult[]).filter((v) =>
            keywordRankMap.has(v.id)
          ).length,
        },
        chunks,
      },
    });
  } catch (err) {
    log.error({ err }, "eval retrieval failed");
    return c.json(
      {
        success: false,
        error: err instanceof Error ? err.message : "Retrieval evaluation failed",
      },
      500
    );
  }
});

export default evalRoutes;
