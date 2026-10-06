/**
 * 检索质量评估指标（纯函数，可脱离数据库单元测试）。
 *
 * 采用二元相关性判定：一个召回项被视为“相关”，当且仅当它的 chunkId 命中
 * chunk 级标注，或其 documentId 命中 doc 级标注。在此判定上计算标准 IR 指标：
 * Precision@K、Recall@K、MRR、nDCG@K、Hit@K。
 *
 * Recall 的口径：
 * - 有 chunk 级标注时按 chunk 计（命中相关 chunk 数 / 标注的相关 chunk 数）；
 * - 否则有 doc 级标注时按 document 计（Top-K 覆盖的相关文档数 / 标注文档数）；
 * - 都没有时返回 null（无法计算召回）。
 */
import type { RankingMetrics, AggregateMetrics } from "@doc-pilot/shared";

/** 参与评估的单条召回项（仅需 id 信息）。 */
export interface RetrievedItem {
  chunkId: string;
  documentId: string;
}

/** 人工标注的相关性 ground truth。 */
export interface RelevanceLabels {
  expectedChunkIds: string[];
  expectedDocumentIds: string[];
}

/** 二元相关性判定：chunk 命中或 doc 命中即为相关。 */
export function isRelevant(item: RetrievedItem, labels: RelevanceLabels): boolean {
  return (
    labels.expectedChunkIds.includes(item.chunkId) ||
    labels.expectedDocumentIds.includes(item.documentId)
  );
}

/**
 * 对一条按分数降序排列的召回列表计算 Top-K 检索指标。
 * @param retrieved 已按最终排序的召回项（长度可大于 k）
 * @param labels    人工标注的相关性 ground truth
 * @param k         截断位置
 */
export function evaluateRanking(
  retrieved: RetrievedItem[],
  labels: RelevanceLabels,
  k: number
): RankingMetrics {
  const kk = Math.max(1, k);
  const topK = retrieved.slice(0, kk);
  const relFlags = topK.map((it) => isRelevant(it, labels));
  const relevantRetrieved = relFlags.filter(Boolean).length;

  // Precision@K：Top-K 中相关项占比
  const precisionAtK = relevantRetrieved / kk;

  // MRR：首个相关项排名的倒数（1-based）
  const firstRelevantIdx = relFlags.indexOf(true);
  const mrr = firstRelevantIdx >= 0 ? 1 / (firstRelevantIdx + 1) : 0;

  // Hit@K：Top-K 内是否至少命中一个相关项
  const hitAtK = relevantRetrieved > 0 ? 1 : 0;

  // nDCG@K（二元相关性）：DCG / IDCG
  const dcg = relFlags.reduce(
    (acc, rel, i) => acc + (rel ? 1 / Math.log2(i + 2) : 0),
    0
  );
  // 理想相关项总数：优先用 chunk 级标注数；仅有 doc 级标注时，
  // 以实际召回的相关项数作为理想上界（衡量排序质量而非绝对召回）。
  const idealRelevant =
    labels.expectedChunkIds.length > 0
      ? labels.expectedChunkIds.length
      : relevantRetrieved;
  const idcgLen = Math.min(idealRelevant, kk);
  let idcg = 0;
  for (let i = 0; i < idcgLen; i++) idcg += 1 / Math.log2(i + 2);
  const ndcgAtK = idcg > 0 ? dcg / idcg : 0;

  // Recall@K：按标注口径选择 chunk 级或 doc 级
  let recallAtK: number | null = null;
  let recallBasis: RankingMetrics["recallBasis"] = null;
  if (labels.expectedChunkIds.length > 0) {
    const hit = new Set(
      topK
        .filter((it) => labels.expectedChunkIds.includes(it.chunkId))
        .map((it) => it.chunkId)
    );
    recallAtK = hit.size / labels.expectedChunkIds.length;
    recallBasis = "chunk";
  } else if (labels.expectedDocumentIds.length > 0) {
    const hit = new Set(
      topK
        .filter((it) => labels.expectedDocumentIds.includes(it.documentId))
        .map((it) => it.documentId)
    );
    recallAtK = hit.size / labels.expectedDocumentIds.length;
    recallBasis = "document";
  }

  return {
    k: kk,
    precisionAtK: round4(precisionAtK),
    recallAtK: recallAtK == null ? null : round4(recallAtK),
    recallBasis,
    hitAtK,
    mrr: round4(mrr),
    ndcgAtK: round4(ndcgAtK),
    relevantRetrieved,
  };
}

/**
 * 跨用例聚合：对各指标取平均。Recall 仅对可计算（非 null）的用例求平均，
 * 若无任何用例可计算 Recall，则聚合 Recall 亦为 null。
 */
export function aggregateRankingMetrics(list: RankingMetrics[]): AggregateMetrics {
  const n = list.length;
  if (n === 0) {
    return {
      caseCount: 0,
      precisionAtK: 0,
      recallAtK: null,
      mrr: 0,
      ndcgAtK: 0,
      hitAtK: 0,
    };
  }
  const avg = (f: (m: RankingMetrics) => number) =>
    list.reduce((s, m) => s + f(m), 0) / n;

  const withRecall = list.filter((m) => m.recallAtK != null);
  const recallAtK = withRecall.length
    ? round4(
        withRecall.reduce((s, m) => s + (m.recallAtK as number), 0) /
          withRecall.length
      )
    : null;

  return {
    caseCount: n,
    precisionAtK: round4(avg((m) => m.precisionAtK)),
    recallAtK,
    mrr: round4(avg((m) => m.mrr)),
    ndcgAtK: round4(avg((m) => m.ndcgAtK)),
    hitAtK: round4(avg((m) => m.hitAtK)),
  };
}

function round4(n: number): number {
  return Math.round(n * 1e4) / 1e4;
}
