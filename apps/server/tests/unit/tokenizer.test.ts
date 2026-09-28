import { describe, it, expect } from "vitest";
import { tokenizeQuery } from "../../src/pipeline/tokenizer";

describe("tokenizeQuery", () => {
  it("extracts lowercase Latin words of length >= 2", () => {
    const terms = tokenizeQuery("How does RAG work?");
    expect(terms).toEqual(expect.arrayContaining(["how", "does", "rag", "work"]));
  });

  it("ignores single-character Latin tokens", () => {
    expect(tokenizeQuery("a b c")).toEqual([]);
  });

  it("produces whole CJK runs plus bigrams", () => {
    const terms = tokenizeQuery("知识库检索");
    expect(terms).toContain("知识库检索");
    expect(terms).toEqual(
      expect.arrayContaining(["知识", "识库", "库检", "检索"])
    );
  });

  it("handles mixed CJK + Latin + digits", () => {
    const terms = tokenizeQuery("RAG 检索 top5");
    expect(terms).toEqual(expect.arrayContaining(["rag", "top5", "检索"]));
  });

  it("returns empty for empty / single CJK char input", () => {
    expect(tokenizeQuery("")).toEqual([]);
    expect(tokenizeQuery("知")).toEqual([]);
  });

 it("dedupes repeated terms", () => {
    const terms = tokenizeQuery("rag rag RAG 检索 检索");
    expect(new Set(terms).size).toBe(terms.length); // no duplicates
    expect(terms.filter((t) => t === "rag").length).toBe(1);
  });

  it("caps the number of terms at 32", () => {
    // 40 distinct CJK chars -> 1 whole run + 39 distinct bigrams = 40 terms
    let s = "";
    for (let i = 0; i < 40; i++) s += String.fromCharCode(0x4e00 + i);
    const terms = tokenizeQuery(s);
    expect(terms.length).toBe(32);
    expect(new Set(terms).size).toBe(32);
  });
});
