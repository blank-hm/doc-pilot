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
  /** 用于排序的最终重排分数。 */
  score: number;
  // --- 混合检索诊断信息 ---
  /** 若该 chunk 由向量检索召回，则为余弦相似度（1 - 距离）。 */
  vectorScore?: number;
  /** 若由关键词检索召回，则为匹配到的查询词数量。 */
  keywordMatches?: number;
  /** 查询词在 chunk 内容中出现的比例。 */
  coverage?: number;
}

interface Candidate {
  id: string;
  documentId: string;
  content: string;
  vectorScore: number;
  keywordMatches: number;
}

/** 每路信号召回的数量多于 topK，为融合/重排留出操作空间。 */
const CANDIDATE_MULTIPLIER = 4;
const MIN_CANDIDATES = 20;

/**
 * 混合检索：向量（语义）+ 关键词（词法）召回，通过倒数排名融合
 * （Reciprocal Rank Fusion）合并，并按词法覆盖率重排。
 *
 * 为何采用混合：纯向量检索会漏掉精确词/专有名词，而纯关键词检索会漏掉
 * 同义改写。按排名融合两者，避免了校准两个不可比分数尺度的麻烦。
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

  // 并行执行两路召回
  const [vectorHits, keywordHits] = await Promise.all([
    searchSimilar(queryEmbedding, knowledgeBaseId, candidateK),
    terms.length > 0
      ? searchKeyword(terms, knowledgeBaseId, candidateK)
      : (Promise.resolve([]) as Promise<KeywordSearchResult[]>),
  ]);

  // 按 chunk id 合并候选，保留两路信号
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

  // 融合两个排名列表（基于排名），再按覆盖率重排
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

  // 补充文档名称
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
