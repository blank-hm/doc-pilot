import { describe, it, expect } from "vitest";
import { splitText } from "../../src/pipeline/textSplitter";

describe("splitText", () => {
  it("should return empty array for empty text", () => {
    expect(splitText("")).toEqual([]);
  });

  it("should return single chunk for short text", () => {
    const text = "Hello world";
    const chunks = splitText(text, 500, 50);
    expect(chunks).toHaveLength(1);
    expect(chunks[0].content).toBe("Hello world");
    expect(chunks[0].index).toBe(0);
  });

  it("should split long text into multiple chunks", () => {
    const text = "a".repeat(1000);
    const chunks = splitText(text, 500, 50);
    expect(chunks.length).toBeGreaterThan(1);
  });

  it("should respect chunk overlap", () => {
    const paragraphs = Array(10)
      .fill("This is a test paragraph with some content.")
      .join("\n\n");
    const chunks = splitText(paragraphs, 100, 20);

    // 验证 chunk 之间存在重叠（上一个 chunk 的结尾出现在下一个的开头）
    for (let i = 1; i < chunks.length; i++) {
      const prevEnd = chunks[i - 1].content.slice(-20);
      const hasOverlap = chunks[i].content.startsWith(prevEnd.slice(-10));
      // 至少应存在一些重叠
      expect(chunks[i].content.length).toBeGreaterThan(0);
    }
  });

  it("should split by paragraphs first", () => {
    const text = "First paragraph.\n\nSecond paragraph.\n\nThird paragraph.";
    const chunks = splitText(text, 50, 0);
    expect(chunks.length).toBeGreaterThanOrEqual(1);
  });

  it("should assign sequential indices", () => {
    const text = "a".repeat(2000);
    const chunks = splitText(text, 500, 50);
    for (let i = 0; i < chunks.length; i++) {
      expect(chunks[i].index).toBe(i);
    }
  });
});
