import { CHUNK_SIZE, CHUNK_OVERLAP } from "@doc-pilot/shared";
import type { ParsedChunk, ChunkType } from "./pdfParser.js";

export interface TextChunk {
  content: string;
  index: number;
  type?: ChunkType;
  metadata?: Record<string, unknown>;
}

/**
 * 使用递归字符切分策略将文本切分为 chunk。
 * 优先按段落切分，其次按句子，最后按字符。
 * 
 * 增强版：支持表格保护，避免跨行拆分导致语义丢失。
 */
export function splitText(
  text: string,
  chunkSize: number = CHUNK_SIZE,
  chunkOverlap: number = CHUNK_OVERLAP
): TextChunk[] {
  const separators = ["\n\n", "\n", "。", ".", "！", "!", "？", "?", " ", ""];
  const chunks: TextChunk[] = [];

  function splitRecursive(
    text: string,
    separatorIndex: number
  ): string[] {
    if (text.length <= chunkSize) {
      return [text];
    }

    if (separatorIndex >= separators.length) {
      // 兜底：按 chunkSize 硬切分
      const result: string[] = [];
      for (let i = 0; i < text.length; i += chunkSize - chunkOverlap) {
        result.push(text.slice(i, i + chunkSize));
      }
      return result;
    }

    const separator = separators[separatorIndex];
    const parts = separator ? text.split(separator) : [text];
    const merged: string[] = [];
    let current = "";

    for (const part of parts) {
      const candidate = current ? current + separator + part : part;

      if (candidate.length <= chunkSize) {
        current = candidate;
      } else {
        if (current) {
          merged.push(current);
        }
        // 如果单个 part 超过 chunkSize，尝试下一个分隔符
        if (part.length > chunkSize) {
          const subChunks = splitRecursive(part, separatorIndex + 1);
          merged.push(...subChunks);
          current = "";
        } else {
          current = part;
        }
      }
    }

    if (current) {
      merged.push(current);
    }

    return merged;
  }

  const rawChunks = splitRecursive(text, 0);

  // 应用重叠（overlap）
  for (let i = 0; i < rawChunks.length; i++) {
    let content = rawChunks[i];

    if (i > 0 && chunkOverlap > 0) {
      const prevChunk = rawChunks[i - 1];
      const overlapText = prevChunk.slice(-chunkOverlap);
      content = overlapText + content;
    }

    content = content.trim();
    if (content.length > 0) {
      chunks.push({
        content,
        index: chunks.length,
      });
    }
  }

  return chunks;
}

/**
 * 基于预解析的结构化 chunk 进行分片。
 * 表格类型的内容作为独立 chunk 不拆分，保留完整表结构。
 * 
 * @param parsedChunks 预解析的结构化块（来自 pdfParser）
 * @param chunkSize 目标块大小
 * @param chunkOverlap 块间重叠
 */
export function splitStructuredChunks(
  parsedChunks: ParsedChunk[],
  chunkSize: number = CHUNK_SIZE,
  chunkOverlap: number = CHUNK_OVERLAP
): TextChunk[] {
  const result: TextChunk[] = [];
  let currentIndex = 0;

  for (const chunk of parsedChunks) {
    // 表格类型：作为独立块，不拆分
    if (chunk.type === "table") {
      result.push({
        content: chunk.content,
        index: currentIndex++,
        type: "table",
        metadata: chunk.metadata,
      });
      continue;
    }

    // 其他类型：正常分片
    const splitChunks = splitText(chunk.content, chunkSize, chunkOverlap);
    
    for (const sc of splitChunks) {
      result.push({
        content: sc.content,
        index: currentIndex++,
        type: chunk.type || "text",
        metadata: chunk.metadata,
      });
    }
  }

  // 重新编号索引
  return result.map((c, i) => ({ ...c, index: i }));
}
