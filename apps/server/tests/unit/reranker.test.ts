import { describe, it, expect } from "vitest";
import {
  rrfFuse,
  computeCoverage,
  rerankScore,
  RRF_K,
} from "../../src/pipeline/reranker";

describe("rrfFuse", () => {
  it("scores by reciprocal rank across lists", () => {
    const fused = rrfFuse([
      ["a", "b"],
      ["b", "c"],
    ]);
    // a: rank0 in list1 only
    expect(fused.get("a")).toBeCloseTo(1 / (RRF_K + 1), 10);
    // c: rank1 in list2 only
    expect(fused.get("c")).toBeCloseTo(1 / (RRF_K + 2), 10);
    // b: rank1 in list1 + rank0 in list2 -> highest
    expect(fused.get("b")).toBeCloseTo(1 / (RRF_K + 2) + 1 / (RRF_K + 1), 10);
    expect(fused.get("b")!).toBeGreaterThan(fused.get("a")!);
    expect(fused.get("b")!).toBeGreaterThan(fused.get("c")!);
  });

  it("returns an empty map for no lists", () => {
    expect(rrfFuse([]).size).toBe(0);
  });
});

describe("computeCoverage", () => {
  it("returns fraction of terms present", () => {
    expect(computeCoverage("hello world", ["hello", "foo"])).toBe(0.5);
    expect(computeCoverage("hello world", ["hello", "world"])).toBe(1);
    expect(computeCoverage("hello world", ["foo", "bar"])).toBe(0);
  });

  it("is case-insensitive", () => {
    expect(computeCoverage("Hello World", ["hello"])).toBe(1);
  });

  it("returns 0 for empty terms or empty content", () => {
    expect(computeCoverage("anything", [])).toBe(0);
    expect(computeCoverage("", ["a"])).toBe(0);
  });
});

describe("rerankScore", () => {
  it("boosts rrf by coverage", () => {
    expect(rerankScore(1, 0)).toBe(1); // no coverage -> unchanged
    expect(rerankScore(1, 1, 0.5)).toBe(1.5); // full coverage -> +50%
    expect(rerankScore(2, 0.5, 0.5)).toBe(2.5);
  });

  it("higher coverage always ranks above lower coverage at equal rrf", () => {
    expect(rerankScore(1, 0.8)).toBeGreaterThan(rerankScore(1, 0.2));
  });
});
