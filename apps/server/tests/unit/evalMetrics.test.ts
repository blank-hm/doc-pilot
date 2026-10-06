import { describe, it, expect } from "vitest";
import {
  evaluateRanking,
  aggregateRankingMetrics,
  isRelevant,
  type RetrievedItem,
} from "../../src/pipeline/evalMetrics.js";

const item = (chunkId: string, documentId: string): RetrievedItem => ({
  chunkId,
  documentId,
});

describe("isRelevant", () => {
  it("chunk 命中或 doc 命中即视为相关", () => {
    expect(isRelevant(item("c1", "d1"), { expectedChunkIds: ["c1"], expectedDocumentIds: [] })).toBe(true);
    expect(isRelevant(item("c9", "d2"), { expectedChunkIds: [], expectedDocumentIds: ["d2"] })).toBe(true);
    expect(isRelevant(item("c9", "d9"), { expectedChunkIds: ["c1"], expectedDocumentIds: ["d2"] })).toBe(false);
  });
});

describe("evaluateRanking", () => {
  it("chunk 级标注：计算 precision/recall/mrr/ndcg", () => {
    const retrieved = [item("c1", "d1"), item("c2", "d1"), item("c3", "d2")];
    const m = evaluateRanking(retrieved, { expectedChunkIds: ["c1", "c2"], expectedDocumentIds: [] }, 3);
    expect(m.relevantRetrieved).toBe(2);
    expect(m.precisionAtK).toBeCloseTo(2 / 3, 4);
    expect(m.recallAtK).toBeCloseTo(1, 4);
    expect(m.recallBasis).toBe("chunk");
    expect(m.mrr).toBe(1);
    expect(m.hitAtK).toBe(1);
    expect(m.ndcgAtK).toBeCloseTo(1, 4);
  });

  it("首个相关项在第 2 位：mrr=0.5，ndcg<1", () => {
    const retrieved = [item("c9", "d9"), item("c1", "d1")];
    const m = evaluateRanking(retrieved, { expectedChunkIds: ["c1"], expectedDocumentIds: [] }, 2);
    expect(m.precisionAtK).toBeCloseTo(0.5, 4);
    expect(m.mrr).toBeCloseTo(0.5, 4);
    expect(m.recallAtK).toBeCloseTo(1, 4);
    // dcg = 1/log2(3)，idcg = 1/log2(2) = 1
    expect(m.ndcgAtK).toBeCloseTo(1 / Math.log2(3), 4);
  });

  it("仅有 doc 级标注：recall 按 document 口径计算", () => {
    const retrieved = [item("c1", "d1"), item("c2", "d2")];
    const m = evaluateRanking(retrieved, { expectedChunkIds: [], expectedDocumentIds: ["d2"] }, 2);
    expect(m.recallBasis).toBe("document");
    expect(m.recallAtK).toBeCloseTo(1, 4);
    expect(m.mrr).toBeCloseTo(0.5, 4);
    expect(m.relevantRetrieved).toBe(1);
  });

  it("无任何标注：recall 为 null，其余指标为 0", () => {
    const m = evaluateRanking([item("c1", "d1")], { expectedChunkIds: [], expectedDocumentIds: [] }, 1);
    expect(m.recallAtK).toBeNull();
    expect(m.recallBasis).toBeNull();
    expect(m.precisionAtK).toBe(0);
    expect(m.mrr).toBe(0);
    expect(m.ndcgAtK).toBe(0);
    expect(m.hitAtK).toBe(0);
  });

  it("Top-K 截断：k 之外的相关项不计入", () => {
    const retrieved = [item("c9", "d9"), item("c8", "d8"), item("c1", "d1")];
    const m = evaluateRanking(retrieved, { expectedChunkIds: ["c1"], expectedDocumentIds: [] }, 2);
    expect(m.relevantRetrieved).toBe(0);
    expect(m.hitAtK).toBe(0);
    expect(m.mrr).toBe(0);
  });
});

describe("aggregateRankingMetrics", () => {
  it("空列表返回全 0 且 recall=null", () => {
    const agg = aggregateRankingMetrics([]);
    expect(agg.caseCount).toBe(0);
    expect(agg.recallAtK).toBeNull();
  });

  it("recall 仅对非 null 用例求平均", () => {
    const a = evaluateRanking([item("c1", "d1")], { expectedChunkIds: ["c1"], expectedDocumentIds: [] }, 1);
    const b = evaluateRanking([item("c1", "d1")], { expectedChunkIds: [], expectedDocumentIds: [] }, 1);
    const agg = aggregateRankingMetrics([a, b]);
    expect(agg.caseCount).toBe(2);
    // a.recall=1, b.recall=null → 平均只算 a = 1
    expect(agg.recallAtK).toBeCloseTo(1, 4);
    // precision: a=1, b=0 → 0.5
    expect(agg.precisionAtK).toBeCloseTo(0.5, 4);
  });
});
