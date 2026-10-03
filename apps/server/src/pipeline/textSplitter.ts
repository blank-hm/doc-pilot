import { CHUNK_SIZE, CHUNK_OVERLAP } from "@doc-pilot/shared";

export interface TextChunk {
  content: string;
  index: number;
  metadata?: Record<string, unknown>;
}

/**
 * 使用递归字符切分策略将文本切分为 chunk。
 * 优先按段落切分，其次按句子，最后按字符。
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
