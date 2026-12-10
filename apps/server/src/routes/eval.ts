import { Hono } from "hono";
import { generateEmbedding, generateEmbeddings } from "../services/embeddingService.js";
import {
  searchSimilar,
  searchKeyword,
  type VectorSearchResult,
  type KeywordSearchResult,
} from "../pipeline/vectorStore.js";
import { tokenizeQuery } from "../pipeline/tokenizer.js";
import { rrfFuse, computeCoverage, rerankScore, RRF_K, COVERAGE_BONUS } from "../pipeline/reranker.js";
import { retrieveContext, type RetrievalResult } from "../services/retrievalService.js";
import {
  evaluateRanking,
  aggregateRankingMetrics,
  type RetrievedItem,
} from "../pipeline/evalMetrics.js";
import { providerManager } from "../providers/providerManager.js";
import { recordLlmCall } from "../lib/observability.js";
import {
  TOP_K,
  CHUNK_SIZE,
  CHUNK_OVERLAP,
  type EvalCase,
  type CreateEvalCaseInput,
  type EvalCaseResult,
  type EvalMetricsResponse,
} from "@doc-pilot/shared";
import { prisma } from "../db/client.js";
import { createChildLogger } from "../lib/logger.js";
import type { AuthEnv } from "../middleware/auth.js";
import { findOwnedKnowledgeBase, findOwnedDocument } from "../lib/ownership.js";
import { splitText } from "../pipeline/textSplitter.js";
import { semanticSplit, analyzeSemanticSplit } from "../pipeline/semanticSplitter.js";

const log = createChildLogger("eval");

const evalRoutes = new Hono<AuthEnv>();

/** 单个 chunk 结果，含完整的检索诊断信息 */
interface EvalChunkResult {
  chunkId: string;
  documentId: string;
  documentName: string;
  content: string;
  chunkIndex: number;
  // 分数
  vectorScore: number;
  vectorRank: number | null;
  keywordMatches: number;
  keywordRank: number | null;
  rrfScore: number;
  coverage: number;
  finalScore: number;
  finalRank: number;
}

/** 策略对比结果 */
interface StrategyResult {
  strategy: "vector" | "keyword" | "hybrid";
  chunks: EvalChunkResult[];
  totalCandidates: number;
}

/**
 * GET /api/eval/retrieval
 *
 * 查询参数：
 *   - query（必填）：待评估的检索查询
 *   - knowledgeBaseId（必填）：目标知识库
 *   - topK（可选，默认 5）：返回的结果数量
 *   - strategy（可选，默认 "hybrid"）："vector" | "keyword" | "hybrid" | "compare"
 *     "compare" 会并列返回三种策略的结果。
 *
 * 返回完整的检索诊断信息，包括每个阶段各 chunk 的分数。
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

  // 数据隔离：只能评估自己知识库的检索结果
  const kb = await findOwnedKnowledgeBase(c.get("userId"), knowledgeBaseId);
  if (!kb) {
    return c.json({ success: false, error: "知识库不存在" }, 404);
  }

  log.info({ query, knowledgeBaseId, topK, strategy }, "eval retrieval request");

  try {
    const startTime = Date.now();

    // 分词与向量化并行执行
    const terms = tokenizeQuery(query);
    const queryEmbedding = await generateEmbedding(query);

    const candidateK = Math.max(topK * 4, 20);

    // 并行执行两路召回
    const [vectorHits, keywordHits] = await Promise.all([
      searchSimilar(queryEmbedding, knowledgeBaseId, candidateK),
      terms.length > 0
        ? searchKeyword(terms, knowledgeBaseId, candidateK)
        : (Promise.resolve([]) as Promise<KeywordSearchResult[]>),
    ]);

    // 为每种策略构建排名映射
    const vectorRankMap = new Map<string, number>();
    (vectorHits as VectorSearchResult[]).forEach((v, i) => vectorRankMap.set(v.id, i));

    const keywordRankMap = new Map<string, number>();
    keywordHits.forEach((k, i) => keywordRankMap.set(k.id, i));

    // 合并所有候选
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

    // RRF 融合
    const fused = rrfFuse([
      (vectorHits as VectorSearchResult[]).map((v) => v.id),
      keywordHits.map((k) => k.id),
    ]);

    // 为所有候选计算覆盖率与最终分数
    const allScored = Array.from(candidates.values()).map((cand) => {
      const rrf = fused.get(cand.id) ?? 0;
      const coverage = computeCoverage(cand.content, terms);
      const finalScore = rerankScore(rrf, coverage);
      return { cand, rrf, coverage, finalScore };
    });
    allScored.sort((a, b) => b.finalScore - a.finalScore);

    // 补充文档名称
    const documentIds = [...new Set(allScored.map((s) => s.cand.documentId))];
    const documents = await prisma.document.findMany({
      where: { id: { in: documentIds } },
      select: { id: true, filename: true },
    });
    const docMap = new Map(documents.map((d) => [d.id, d.filename]));

    // 构建完整的评估结果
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
      // 返回三种策略的结果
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

    // 单策略模式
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
      // hybrid（默认）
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

/* ================================================================== */
/* 量化评估：golden set 管理 + Top-K 检索指标 + 可选 LLM 评审      */
/* ================================================================== */

/** LLM-as-judge 系统提示：评估检索上下文对回答问题的充分性。 */
const JUDGE_SYSTEM_PROMPT = `你是检索质量评审员。判断“检索到的上下文”是否足以回答“用户问题”。
只输出一个 JSON 对象，不要任何多余文字：{"score": <0到1之间的小数>, "reason": "<不超过30字的理由>"}
score 含义：1 表示上下文完全足以回答，0 表示完全无关或不足以回答。`;

/** Prisma Json 字段安全解析为字符串数组。 */
function parseJsonArray(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.filter((v): v is string => typeof v === "string");
  }
  return [];
}

interface EvalCaseRow {
  id: string;
  knowledgeBaseId: string;
  question: string;
  expectedChunkIds: unknown;
  expectedDocumentIds: unknown;
  note: string | null;
  createdAt: Date;
}

function mapEvalCase(row: EvalCaseRow): EvalCase {
  return {
    id: row.id,
    knowledgeBaseId: row.knowledgeBaseId,
    question: row.question,
    expectedChunkIds: parseJsonArray(row.expectedChunkIds),
    expectedDocumentIds: parseJsonArray(row.expectedDocumentIds),
    note: row.note,
    createdAt: row.createdAt.toISOString(),
  };
}

/** 解析 LLM 评审输出，鲁棒地提取 {score, reason}。 */
function parseJudgeOutput(raw: string): { score: number | null; reason?: string } {
  try {
    const m = raw.match(/\{[\s\S]*\}/);
    if (!m) return { score: null };
    const obj = JSON.parse(m[0]) as { score?: unknown; reason?: unknown };
    const s = Number(obj.score);
    const score = Number.isFinite(s)
      ? Math.round(Math.max(0, Math.min(1, s)) * 1e4) / 1e4
      : null;
    const reason =
      typeof obj.reason === "string" ? obj.reason.slice(0, 200) : undefined;
    return { score, reason };
  } catch {
    return { score: null };
  }
}

/** 调用当前 provider 对检索上下文的充分性打分（0-1）；失败返回 null。 */
async function judgeContextSufficiency(
  question: string,
  retrieved: RetrievalResult[]
): Promise<{ score: number | null; reason?: string }> {
  const provider = providerManager.getProvider();
  const contextStr = retrieved
    .map((r, i) => `[${i + 1}] ${r.content}`)
    .join("\n\n")
    .slice(0, 6000);
  const promptText = `用户问题：${question}\n\n检索到的上下文：\n${contextStr || "（无）"}`;
  const start = Date.now();
  try {
    const raw = await provider.createChatCompletion({
      messages: [
        { role: "system", content: JUDGE_SYSTEM_PROMPT },
        { role: "user", content: promptText },
      ],
      maxTokens: 200,
    });
    const parsed = parseJudgeOutput(raw);
    recordLlmCall({
      provider: provider.name,
      model: provider.chatModel,
      operation: "judge",
      latencyMs: Date.now() - start,
      promptText,
      completionText: raw,
      status: "success",
      meta: { score: parsed.score },
    });
    return parsed;
  } catch (err) {
    recordLlmCall({
      provider: provider.name,
      model: provider.chatModel,
      operation: "judge",
      latencyMs: Date.now() - start,
      promptText,
      status: "error",
      error: err instanceof Error ? err.message : String(err),
    });
    log.warn({ err }, "llm judge failed");
    return { score: null };
  }
}

/**
 * GET /api/eval/cases?knowledgeBaseId=xxx
 * 列出某知识库的全部评估用例（golden set）。
 */
evalRoutes.get("/cases", async (c) => {
  const knowledgeBaseId = c.req.query("knowledgeBaseId");
  if (!knowledgeBaseId) {
    return c.json(
      { success: false, error: "knowledgeBaseId is required" },
      400
    );
  }

  // 数据隔离：只能查看自己知识库的评估用例
  const kb = await findOwnedKnowledgeBase(c.get("userId"), knowledgeBaseId);
  if (!kb) {
    return c.json({ success: false, error: "知识库不存在" }, 404);
  }

  const cases = await prisma.evalCase.findMany({
    where: { knowledgeBaseId },
    orderBy: { createdAt: "asc" },
  });
  return c.json({ success: true, data: cases.map(mapEvalCase) });
});

/**
 * POST /api/eval/cases
 * 新增一条评估用例。body: CreateEvalCaseInput。
 */
evalRoutes.post("/cases", async (c) => {
  const body = await c.req.json<CreateEvalCaseInput>();
  if (!body.knowledgeBaseId || !body.question?.trim()) {
    return c.json(
      { success: false, error: "knowledgeBaseId and question are required" },
      400
    );
  }

  // 数据隔离：只能向自己的知识库添加评估用例
  const kb = await findOwnedKnowledgeBase(c.get("userId"), body.knowledgeBaseId);
  if (!kb) {
    return c.json({ success: false, error: "知识库不存在" }, 404);
  }

  const created = await prisma.evalCase.create({
    data: {
      knowledgeBaseId: body.knowledgeBaseId,
      question: body.question.trim(),
      expectedChunkIds: body.expectedChunkIds ?? [],
      expectedDocumentIds: body.expectedDocumentIds ?? [],
      note: body.note ?? null,
    },
  });
  return c.json({ success: true, data: mapEvalCase(created) }, 201);
});

/**
 * DELETE /api/eval/cases/:id
 * 删除一条评估用例（不存在时由全局错误处理映射为 404）。
 */
evalRoutes.delete("/cases/:id", async (c) => {
  const id = c.req.param("id");

  // 数据隔离：只能删除自己知识库的评估用例
  const result = await prisma.evalCase.deleteMany({
    where: { id, knowledgeBase: { userId: c.get("userId") } },
  });
  if (result.count === 0) {
    return c.json({ success: false, error: "评估用例不存在" }, 404);
  }

  return c.json({ success: true });
});

/**
 * POST /api/eval/metrics
 * 对某知识库的整个 golden set 跑一遍真实检索（复用生产路径 retrieveContext），
 * 逐用例计算 Top-K 指标并聚合。body: { knowledgeBaseId, topK?, judge? }。
 *
 * judge=true 时额外调用 LLM 对每个用例的检索上下文充分性打分（会产生 LLM 成本）。
 * 用例串行执行，避免瞬时并发触发 embedding 限流。
 */
evalRoutes.post("/metrics", async (c) => {
  try {
    const body = await c.req.json<{
      knowledgeBaseId: string;
      topK?: number;
      judge?: boolean;
    }>();
    const knowledgeBaseId = body.knowledgeBaseId;
    if (!knowledgeBaseId) {
      return c.json(
        { success: false, error: "knowledgeBaseId is required" },
        400
      );
    }

    // 数据隔离：只能评估自己知识库的 golden set
    const kb = await findOwnedKnowledgeBase(c.get("userId"), knowledgeBaseId);
    if (!kb) {
      return c.json({ success: false, error: "知识库不存在" }, 404);
    }

    const topK = body.topK && body.topK > 0 ? body.topK : TOP_K;
    const wantJudge = !!body.judge;

    const cases = await prisma.evalCase.findMany({
      where: { knowledgeBaseId },
      orderBy: { createdAt: "asc" },
    });
    log.info(
      { knowledgeBaseId, topK, caseCount: cases.length, judge: wantJudge },
      "running eval metrics"
    );

    const results: EvalCaseResult[] = [];
    for (const ec of cases) {
      const labels = {
        expectedChunkIds: parseJsonArray(ec.expectedChunkIds),
        expectedDocumentIds: parseJsonArray(ec.expectedDocumentIds),
      };
      const retrieved = await retrieveContext(ec.question, knowledgeBaseId, topK);
      const items: RetrievedItem[] = retrieved.map((r) => ({
        chunkId: r.chunkId,
        documentId: r.documentId,
      }));
      const metrics = evaluateRanking(items, labels, topK);

      let judgeScore: number | null = null;
      let judgeReason: string | undefined;
      if (wantJudge) {
        const judged = await judgeContextSufficiency(ec.question, retrieved);
        judgeScore = judged.score;
        judgeReason = judged.reason;
      }

      results.push({
        caseId: ec.id,
        question: ec.question,
        metrics,
        judgeScore,
        ...(judgeReason ? { judgeReason } : {}),
        retrievedCount: retrieved.length,
      });
    }

    const aggregate = aggregateRankingMetrics(results.map((r) => r.metrics));
    const data: EvalMetricsResponse = {
      knowledgeBaseId,
      topK,
      caseCount: cases.length,
      judged: wantJudge,
      aggregate,
      results,
    };
    return c.json({ success: true, data });
  } catch (err) {
    log.error({ err }, "eval metrics failed");
    return c.json(
      {
        success: false,
        error: err instanceof Error ? err.message : "Eval metrics failed",
      },
      500
    );
  }
});

/* ================================================================== */
/* 切分策略 A/B 对比：同一文档用两种策略切分，对比效果               */
/* ================================================================== */

/** 单个切分策略的分析结果 */
interface StrategyAnalysis {
  strategy: "recursive" | "semantic";
  chunkCount: number;
  avgChunkSize: number;
  minChunkSize: number;
  maxChunkSize: number;
  avgTokens: number;
  /** 语义切分专属：句子间平均相似度 */
  avgSimilarity: number | null;
  /** 语义切分专属：最小相似度 */
  minSimilarity: number | null;
  /** 各 chunk 的字符数 */
  chunkSizes: number[];
  /** 长度分布分桶 */
  distribution: { range: string; count: number }[];
}

/** A/B 对比结果 */
interface ChunkCompareResult {
  documentId: string;
  filename: string;
  totalChars: number;
  totalSentences: number;
  strategies: [StrategyAnalysis, StrategyAnalysis];
  /** 语义切分的详细相似度数据（用于可视化） */
  semanticDetail: {
    sentences: string[];
    similarities: number[];
    splitPoints: number[];
  } | null;
}

/**
 * POST /api/eval/chunk-compare
 *
 * 对某篇文档执行两种切分策略的 A/B 对比。
 * body: { documentId: string }
 *
 * 返回两种策略的 chunk 数量、大小分布、语义相似度等对比数据。
 */
evalRoutes.post("/chunk-compare", async (c) => {
  try {
    const body = await c.req.json<{ documentId: string }>();
    const { documentId } = body;
    if (!documentId) {
      return c.json(
        { success: false, error: "documentId is required" },
        400
      );
    }

    // 读取文档及其 chunks（数据隔离：只能对比自己知识库下的文档）
    const doc = await findOwnedDocument(c.get("userId"), documentId);
    if (!doc) {
      return c.json({ success: false, error: "Document not found" }, 404);
    }

    const existingChunks = await prisma.documentChunk.findMany({
      where: { documentId },
      orderBy: { chunkIndex: "asc" },
      select: { content: true, chunkIndex: true },
    });

    if (existingChunks.length === 0) {
      return c.json(
        { success: false, error: "Document has no chunks" },
        400
      );
    }

    // 重建原始文本（按 chunk 顺序拼接）
    const fullText = existingChunks.map((c) => c.content).join("\n\n");

    log.info(
      { documentId, textLength: fullText.length },
      "starting chunk strategy comparison"
    );

    // --- 策略 1: 递归字符切分 ---
    const recursiveChunks = splitText(fullText, CHUNK_SIZE, CHUNK_OVERLAP);
    const recursiveSizes = recursiveChunks.map((c) => c.content.trim().length).filter((l) => l > 0);
    const recursiveAnalysis = buildStrategyAnalysis("recursive", recursiveSizes);

    // --- 策略 2: 语义切分 + 详细分析 ---
    const semanticDetail = await analyzeSemanticSplit(fullText);
    const semanticChunks = await semanticSplit(fullText);
    const semanticSizes = semanticChunks.map((c) => c.content.trim().length).filter((l) => l > 0);
    const semanticAnalysis = buildStrategyAnalysis("semantic", semanticSizes, {
      avgSimilarity: semanticDetail.avgSimilarity,
      minSimilarity: semanticDetail.minSimilarity,
    });

    const result: ChunkCompareResult = {
      documentId: doc.id,
      filename: doc.filename,
      totalChars: fullText.length,
      totalSentences: semanticDetail.sentences.length,
      strategies: [recursiveAnalysis, semanticAnalysis],
      semanticDetail: {
        sentences: semanticDetail.sentences,
        similarities: semanticDetail.similarities,
        splitPoints: semanticDetail.splitPoints,
      },
    };

    log.info(
      {
        documentId,
        recursiveChunks: recursiveAnalysis.chunkCount,
        semanticChunks: semanticAnalysis.chunkCount,
      },
      "chunk comparison complete"
    );

    return c.json({ success: true, data: result });
  } catch (err) {
    log.error({ err }, "chunk compare failed");
    return c.json(
      { success: false, error: err instanceof Error ? err.message : "Chunk compare failed" },
      500
    );
  }
});

/** 构建单个策略的分析结果 */
function buildStrategyAnalysis(
  strategy: "recursive" | "semantic",
  chunkSizes: number[],
  semanticStats?: { avgSimilarity: number; minSimilarity: number }
): StrategyAnalysis {
  if (chunkSizes.length === 0) {
    return {
      strategy,
      chunkCount: 0,
      avgChunkSize: 0,
      minChunkSize: 0,
      maxChunkSize: 0,
      avgTokens: 0,
      avgSimilarity: semanticStats?.avgSimilarity ?? null,
      minSimilarity: semanticStats?.minSimilarity ?? null,
      chunkSizes: [],
      distribution: [],
    };
  }

  const totalChars = chunkSizes.reduce((a, b) => a + b, 0);
  const avgChunkSize = Math.round(totalChars / chunkSizes.length);

  // 估算 token（中日韩约 1 token/字，拉丁约 1 token/4 字符）
  const avgTokens = Math.round(avgChunkSize * 0.7); // 粗略估算

  // 长度分布分桶
  const buckets = [0, 100, 200, 300, 400, 500, 600, 800, 1000, Infinity];
  const distribution: { range: string; count: number }[] = [];
  for (let i = 0; i < buckets.length - 1; i++) {
    const count = chunkSizes.filter(
      (len) => len >= buckets[i] && len < buckets[i + 1]
    ).length;
    if (count > 0 || i < 6) {
      distribution.push({
        range: buckets[i + 1] === Infinity ? `${buckets[i]}+` : `${buckets[i]}-${buckets[i + 1]}`,
        count,
      });
    }
  }

  return {
    strategy,
    chunkCount: chunkSizes.length,
    avgChunkSize,
    minChunkSize: Math.min(...chunkSizes),
    maxChunkSize: Math.max(...chunkSizes),
    avgTokens,
    avgSimilarity: semanticStats?.avgSimilarity ?? null,
    minSimilarity: semanticStats?.minSimilarity ?? null,
    chunkSizes,
    distribution,
  };
}

export default evalRoutes;
