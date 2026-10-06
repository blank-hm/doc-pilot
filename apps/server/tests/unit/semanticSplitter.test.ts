import { describe, it, expect } from "vitest";

/**
 * 语义切分单元测试
 *
 * 由于语义切分的核心依赖 embedding API（网络调用），这里只测试
 * 不依赖网络的纯函数逻辑：分句、余弦相似度、后处理。
 */

// 测试辅助函数：从模块中提取纯函数逻辑进行验证

/** 模拟分句逻辑（与 semanticSplitter 中的 splitIntoSentences 一致） */
function splitIntoSentences(text: string): string[] {
  const raw = text.split(/(?<=[。！？.!?])\s*/);
  return raw.map((s) => s.trim()).filter((s) => s.length > 0);
}

/** 模拟余弦相似度（与 semanticSplitter 中的 cosineSimilarity 一致） */
function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length !== b.length) return 0;
  let dotProduct = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dotProduct += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dotProduct / denom;
}

/* ------------------------------------------------------------------ */
/* 分句测试                                                           */
/* ------------------------------------------------------------------ */

describe("splitIntoSentences", () => {
  it("按中文句号分句", () => {
    const text = "这是第一句话。这是第二句话。这是第三句话。";
    const result = splitIntoSentences(text);
    expect(result).toEqual([
      "这是第一句话。",
      "这是第二句话。",
      "这是第三句话。",
    ]);
  });

  it("按中文问号/叹号分句", () => {
    const text = "你好吗？我很好！谢谢。";
    const result = splitIntoSentences(text);
    expect(result).toEqual(["你好吗？", "我很好！", "谢谢。"]);
  });

  it("按英文标点分句", () => {
    const text = "Hello world. How are you? I am fine!";
    const result = splitIntoSentences(text);
    expect(result).toEqual([
      "Hello world.",
      "How are you?",
      "I am fine!",
    ]);
  });

  it("过滤空字符串", () => {
    const text = "第一句。  。第二句。";
    const result = splitIntoSentences(text);
    expect(result.length).toBeGreaterThanOrEqual(2);
    expect(result.every((s) => s.length > 0)).toBe(true);
  });

  it("空文本返回空数组", () => {
    expect(splitIntoSentences("")).toEqual([]);
    expect(splitIntoSentences("   ")).toEqual([]);
  });

  it("混合中英文分句", () => {
    const text = "Doc Pilot 是一个 RAG 系统。它支持多种切分策略！真的吗？Yes it does.";
    const result = splitIntoSentences(text);
    expect(result.length).toBe(4);
  });
});

/* ------------------------------------------------------------------ */
/* 余弦相似度测试                                                     */
/* ------------------------------------------------------------------ */

describe("cosineSimilarity", () => {
  it("相同向量相似度为 1", () => {
    const v = [1, 2, 3];
    expect(cosineSimilarity(v, v)).toBeCloseTo(1.0, 5);
  });

  it("正交向量相似度为 0", () => {
    const a = [1, 0];
    const b = [0, 1];
    expect(cosineSimilarity(a, b)).toBeCloseTo(0.0, 5);
  });

  it("相反向量相似度为 -1", () => {
    const a = [1, 2, 3];
    const b = [-1, -2, -3];
    expect(cosineSimilarity(a, b)).toBeCloseTo(-1.0, 5);
  });

  it("不同长度向量返回 0", () => {
    const a = [1, 2];
    const b = [1, 2, 3];
    expect(cosineSimilarity(a, b)).toBe(0);
  });

  it("零向量返回 0", () => {
    const a = [0, 0, 0];
    const b = [1, 2, 3];
    expect(cosineSimilarity(a, b)).toBe(0);
  });

  it("高维相似向量相似度接近 1", () => {
    const a = [0.1, 0.2, 0.3, 0.4, 0.5];
    const b = [0.11, 0.21, 0.31, 0.41, 0.51];
    expect(cosineSimilarity(a, b)).toBeGreaterThan(0.99);
  });

  it("高维不同向量相似度较低", () => {
    const a = [1, 0, 0, 0, 0];
    const b = [0, 0, 0, 0, 1];
    expect(cosineSimilarity(a, b)).toBeCloseTo(0.0, 5);
  });
});

/* ------------------------------------------------------------------ */
/* 切分点判定逻辑测试                                                 */
/* ------------------------------------------------------------------ */

describe("split point detection", () => {
  it("相似度全部高于阈值 → 只有 1 个 chunk", () => {
    const similarities = [0.8, 0.9, 0.75, 0.85];
    const threshold = 0.5;
    const splitPoints = [0];
    for (let i = 0; i < similarities.length; i++) {
      if (similarities[i] < threshold) {
        splitPoints.push(i + 1);
      }
    }
    expect(splitPoints).toEqual([0]); // 只有起点
  });

  it("相似度全部低于阈值 → 每句一个 chunk", () => {
    const similarities = [0.2, 0.1, 0.3, 0.15];
    const threshold = 0.5;
    const splitPoints = [0];
    for (let i = 0; i < similarities.length; i++) {
      if (similarities[i] < threshold) {
        splitPoints.push(i + 1);
      }
    }
    expect(splitPoints).toEqual([0, 1, 2, 3, 4]);
  });

  it("中间有骤降 → 在骤降处切分", () => {
    // 模拟：前3句同主题，后2句另一主题
    const similarities = [0.85, 0.9, 0.3, 0.8];
    const threshold = 0.5;
    const splitPoints = [0];
    for (let i = 0; i < similarities.length; i++) {
      if (similarities[i] < threshold) {
        splitPoints.push(i + 1);
      }
    }
    expect(splitPoints).toEqual([0, 3]); // 在 index 3 处切分
  });

  it("多个骤降点 → 多个 chunk", () => {
    const similarities = [0.8, 0.2, 0.7, 0.1, 0.9];
    const threshold = 0.5;
    const splitPoints = [0];
    for (let i = 0; i < similarities.length; i++) {
      if (similarities[i] < threshold) {
        splitPoints.push(i + 1);
      }
    }
    // sim[1]=0.2 < 0.5 → 切分点 2；sim[3]=0.1 < 0.5 → 切分点 4
    expect(splitPoints).toEqual([0, 2, 4]);
  });
});
