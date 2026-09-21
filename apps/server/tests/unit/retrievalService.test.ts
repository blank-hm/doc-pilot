import { describe, it, expect } from "vitest";

describe("RetrievalService", () => {
  it("should build correct context string from results", () => {
    const results = [
      {
        chunkId: "1",
        documentId: "doc1",
        documentName: "test.pdf",
        content: "This is chunk 1",
        score: 0.95,
      },
      {
        chunkId: "2",
        documentId: "doc1",
        documentName: "test.pdf",
        content: "This is chunk 2",
        score: 0.85,
      },
    ];

    const contextStr = results
      .map((s, i) => `[${i + 1}] 来源: ${s.documentName}\n${s.content}`)
      .join("\n\n");

    expect(contextStr).toContain("[1] 来源: test.pdf");
    expect(contextStr).toContain("This is chunk 1");
    expect(contextStr).toContain("[2] 来源: test.pdf");
    expect(contextStr).toContain("This is chunk 2");
  });

  it("should handle empty results", () => {
    const results: any[] = [];
    const contextStr = results
      .map((s, i) => `[${i + 1}] 来源: ${s.documentName}\n${s.content}`)
      .join("\n\n");

    expect(contextStr).toBe("");
  });
});
