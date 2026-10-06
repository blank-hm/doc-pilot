import { CHUNK_SIZE, CHUNK_OVERLAP } from "@doc-pilot/shared";
import { generateEmbeddings } from "../services/embeddingService.js";
import { createChildLogger } from "../lib/logger.js";
import type { TextChunk } from "./textSplitter.js";

const log = createChildLogger("semanticSplitter");

/**
 * 语义切分策略配置
 */
export interface SemanticSplitOptions {
  /** 相邻句 embedding 余弦相似度低于此阈值时切分（默认 0.5） */
  similarityThreshold?: number;
  /** 目标 chunk 最大字符数（默认 CHUNK_SIZE） */
  maxChunkSize?: number;
  /** chunk 间重叠字符数（默认 CHUNK_OVERLAP） */
  chunkOverlap?: number;
  /** 最小 chunk 字符数：低于此值的 chunk 会与相邻 chunk 合并（默认 50） */
  minChunkSize?: number;
}

/**
 * 语义切分中间结果（用于可视化与分析）
 */
export interface SemanticSplitDetail {
  /** 每个句子的内容 */
  sentences: string[];
  /** 相邻句之间的余弦相似度（长度 = sentences.length - 1） */
  similarities: number[];
  /** 切分点索引（在 sentences 数组中的位置） */
  splitPoints: number[];
  /** 平均相似度 */
  avgSimilarity: number;
  /** 最小相似度 */
  minSimilarity: number;
}

/**
 * 计算两个向量的余弦相似度
 */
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

/**
 * 将文本按句子边界切分。
 * 支持中文（。！？）和英文（. ! ?）句末标点。
 */
function splitIntoSentences(text: string): string[] {
  // 按句末标点切分，保留标点在前一句末尾
  const raw = text.split(/(?<=[。！？.!?])\s*/);
  return raw
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

/**
 * 语义切分：在相邻句 embedding 相似度骤降处切分。
 *
 * 算法流程：
 * 1. 按句子边界切分文档
 * 2. 批量计算每个句子的 embedding
 * 3. 计算相邻句的余弦相似度
 * 4. 在相似度 < 阈值处标记为切分点
 * 5. 按切分点组合句子为 chunk
 * 6. 合并过小的 chunk，拆分超大的 chunk
 *
 * 相比递归字符切分，语义切分确保每个 chunk 内部主题一致，
 * 避免将两个不同话题的段落合并到同一个 chunk。
 */
export async function semanticSplit(
  text: string,
  options: SemanticSplitOptions = {}
): Promise<TextChunk[]> {
  const {
    similarityThreshold = 0.5,
    maxChunkSize = CHUNK_SIZE,
    chunkOverlap = CHUNK_OVERLAP,
    minChunkSize = 50,
  } = options;

  if (text.trim().length === 0) return [];

  // Step 1: 分句
  const sentences = splitIntoSentences(text);
  if (sentences.length === 0) return [];

  // 如果只有一个句子，直接返回
  if (sentences.length === 1) {
    return [{ content: sentences[0].trim(), index: 0 }];
  }

  log.info(
    { sentenceCount: sentences.length, similarityThreshold },
    "starting semantic split"
  );

  // Step 2: 批量计算 embedding
  const embeddings = await generateEmbeddings(sentences);

  // Step 3: 计算相邻句余弦相似度
  const similarities: number[] = [];
  for (let i = 0; i < embeddings.length - 1; i++) {
    const sim = cosineSimilarity(embeddings[i], embeddings[i + 1]);
    similarities.push(sim);
  }

  // Step 4: 找切分点（相似度骤降处）
  const splitPointSet = new Set<number>();
  splitPointSet.add(0); // 第一个句子始终是起点

  for (let i = 0; i < similarities.length; i++) {
    if (similarities[i] < similarityThreshold) {
      // 在 i 和 i+1 之间切分 → i+1 是新 chunk 的起点
      splitPointSet.add(i + 1);
    }
  }

  // Step 5: 按切分点组合句子
  const splitPoints = Array.from(splitPointSet).sort((a, b) => a - b);
  const rawChunks: string[] = [];

  for (let i = 0; i < splitPoints.length; i++) {
    const start = splitPoints[i];
    const end = i + 1 < splitPoints.length ? splitPoints[i + 1] : sentences.length;
    const chunkText = sentences.slice(start, end).join(" ");
    rawChunks.push(chunkText);
  }

  // Step 6: 后处理——合并过小 chunk，拆分超大 chunk
  const processedChunks = postProcessChunks(
    rawChunks,
    maxChunkSize,
    minChunkSize,
    chunkOverlap
  );

  log.info(
    {
      sentenceCount: sentences.length,
      rawChunkCount: rawChunks.length,
      finalChunkCount: processedChunks.length,
      avgSimilarity: round4(
        similarities.reduce((a, b) => a + b, 0) / similarities.length
      ),
    },
    "semantic split complete"
  );

  return processedChunks.map((content, i) => ({
    content: content.trim(),
    index: i,
  }));
}

/**
 * 后处理：合并过小的 chunk，递归拆分超大的 chunk。
 */
function postProcessChunks(
  rawChunks: string[],
  maxChunkSize: number,
  minChunkSize: number,
  chunkOverlap: number
): string[] {
  const result: string[] = [];

  // 合并过小的 chunk
  let buffer = "";
  for (const chunk of rawChunks) {
    if (buffer.length === 0) {
      buffer = chunk;
    } else if (buffer.length + chunk.length + 1 < maxChunkSize) {
      // 合并后不超过上限 → 合并
      buffer += " " + chunk;
    } else {
      // 先保存 buffer（如果够大的话）
      if (buffer.length >= minChunkSize) {
        result.push(buffer);
      } else if (result.length > 0) {
        // 太小 → 追加到前一个 chunk
        result[result.length - 1] += " " + buffer;
      } else {
        result.push(buffer);
      }
      buffer = chunk;
    }
  }

  // 处理最后的 buffer
  if (buffer.length > 0) {
    if (buffer.length >= minChunkSize) {
      result.push(buffer);
    } else if (result.length > 0) {
      result[result.length - 1] += " " + buffer;
    } else {
      result.push(buffer);
    }
  }

  // 递归拆分超大的 chunk
  const finalResult: string[] = [];
  for (const chunk of result) {
    if (chunk.length <= maxChunkSize) {
      finalResult.push(chunk);
    } else {
      // 按字符硬切（兜底）
      for (let i = 0; i < chunk.length; i += maxChunkSize - chunkOverlap) {
        finalResult.push(chunk.slice(i, i + maxChunkSize));
      }
    }
  }

  return finalResult.filter((c) => c.trim().length > 0);
}

/**
 * 语义切分分析：返回详细的中间结果，用于可视化对比。
 * 不做实际切分，只计算句子相似度和建议切分点。
 */
export async function analyzeSemanticSplit(
  text: string,
  options: SemanticSplitOptions = {}
): Promise<SemanticSplitDetail> {
  const {
    similarityThreshold = 0.5,
  } = options;

  const sentences = splitIntoSentences(text);
  if (sentences.length <= 1) {
    return {
      sentences,
      similarities: [],
      splitPoints: [0],
      avgSimilarity: 0,
      minSimilarity: 0,
    };
  }

  const embeddings = await generateEmbeddings(sentences);

  const similarities: number[] = [];
  for (let i = 0; i < embeddings.length - 1; i++) {
    similarities.push(cosineSimilarity(embeddings[i], embeddings[i + 1]));
  }

  const splitPoints = [0];
  for (let i = 0; i < similarities.length; i++) {
    if (similarities[i] < similarityThreshold) {
      splitPoints.push(i + 1);
    }
  }

  const avgSimilarity =
    similarities.length > 0
      ? similarities.reduce((a, b) => a + b, 0) / similarities.length
      : 0;
  const minSimilarity =
    similarities.length > 0 ? Math.min(...similarities) : 0;

  return {
    sentences,
    similarities: similarities.map(round4),
    splitPoints,
    avgSimilarity: round4(avgSimilarity),
    minSimilarity: round4(minSimilarity),
  };
}

function round4(n: number): number {
  return Math.round(n * 1e4) / 1e4;
}
