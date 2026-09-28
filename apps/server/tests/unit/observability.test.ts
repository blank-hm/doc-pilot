import { describe, it, expect } from "vitest";
import {
  estimateTokens,
  estimateCost,
  recordLlmCall,
  getRecentLlmCalls,
  getLlmStats,
} from "../../src/lib/observability";

describe("estimateTokens", () => {
  it("returns 0 for empty text", () => {
    expect(estimateTokens("")).toBe(0);
  });

  it("estimates ~1 token per 4 Latin chars", () => {
    expect(estimateTokens("abcd")).toBe(1); // 4 chars -> 1
    expect(estimateTokens("hello world")).toBe(3); // 11 chars -> ceil(2.75)
  });

  it("counts CJK as ~1 token per char", () => {
    expect(estimateTokens("知识")).toBe(2);
  });

  it("mixes CJK and Latin", () => {
    // 2 CJK + 2 Latin -> ceil(2 + 2/4) = ceil(2.5) = 3
    expect(estimateTokens("知识ab")).toBe(3);
  });
});

describe("estimateCost", () => {
  it("uses the per-model price table (USD per 1M tokens)", () => {
    // deepseek-chat input price 0.27 / 1M
    expect(estimateCost("deepseek-chat", 1_000_000, 0)).toBe(0.27);
    // output price 1.1 / 1M
    expect(estimateCost("deepseek-chat", 0, 1_000_000)).toBe(1.1);
  });

  it("falls back to default pricing for unknown models", () => {
    expect(estimateCost("some-unknown-model", 1_000_000, 0)).toBe(0.5);
  });

  it("returns 0 for zero tokens", () => {
    expect(estimateCost("deepseek-chat", 0, 0)).toBe(0);
  });
});

describe("recordLlmCall / stats", () => {
  it("records a successful call with estimated tokens and cost", () => {
    const before = getLlmStats();
    const trace = recordLlmCall({
      provider: "deepseek",
      model: "deepseek-chat",
      operation: "chat",
      latencyMs: 120,
      promptText: "hello world",
      completionText: "hi there",
      status: "success",
    });

    expect(trace.id).toBeGreaterThanOrEqual(0);
    expect(trace.totalTokens).toBeGreaterThan(0);
    expect(trace.estimatedCostUsd).toBeGreaterThan(0);
    expect(trace.latencyMs).toBe(120);

    const after = getLlmStats();
    expect(after.totalCalls).toBe(before.totalCalls + 1);
    expect(after.successCalls).toBe(before.successCalls + 1);
  });

  it("prefers provider-reported total tokens and derives the prompt part", () => {
    const trace = recordLlmCall({
      provider: "gemini",
      model: "gemini-flash-latest",
      operation: "chat",
      latencyMs: 50,
      totalTokens: 1000,
      completionText: "abcd", // estimated -> 1 token
    });

    expect(trace.totalTokens).toBe(1000);
    expect(trace.completionTokens).toBe(1);
    expect(trace.promptTokens).toBe(999);
  });

  it("counts error calls separately", () => {
    const before = getLlmStats();
    recordLlmCall({
      provider: "x",
      model: "y",
      operation: "query-rewrite",
      latencyMs: 10,
      status: "error",
      error: "boom",
    });
    const after = getLlmStats();
    expect(after.errorCalls).toBe(before.errorCalls + 1);
    expect(after.totalCalls).toBe(before.totalCalls + 1);
    expect(after.successCalls).toBe(before.successCalls);
  });

  it("getRecentLlmCalls respects the limit", () => {
    recordLlmCall({ provider: "p", model: "m", operation: "title", latencyMs: 5 });
    recordLlmCall({ provider: "p", model: "m", operation: "title", latencyMs: 5 });
    const recent = getRecentLlmCalls(1);
    expect(recent.length).toBe(1);
  });
});
