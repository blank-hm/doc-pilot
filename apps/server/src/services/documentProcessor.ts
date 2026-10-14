import { prisma } from "../db/client.js";
import { parseDocumentStructured } from "../pipeline/pdfParser.js";
import { splitStructuredChunks } from "../pipeline/textSplitter.js";
import { semanticSplit } from "../pipeline/semanticSplitter.js";
import { generateEmbeddings } from "./embeddingService.js";
import { storeEmbeddingsBatch } from "../pipeline/vectorStore.js";
import { ocrScannedPdf } from "../pipeline/pdfOcrExtractor.js";
import { createChildLogger } from "../lib/logger.js";
import type { SplitStrategy } from "@doc-pilot/shared";

const log = createChildLogger("documentProcessor");

/** chunk 切分结果的统一类型 */
interface ProcessedChunk {
  content: string;
  type: string;
  index: number;
  metadata?: Record<string, unknown>;
}

/**
 * 将切分后的 chunks 生成 embedding 并持久化到数据库。
 * 抽取为独立函数，供普通解析和 OCR 两条路径复用。
 */
async function persistChunksAndEmbeddings(
  documentId: string,
  chunks: ProcessedChunk[],
  splitStrategy: SplitStrategy,
  docLog: any,
  extraLogMeta?: Record<string, unknown>
): Promise<void> {
  // 先在事务外生成 embedding（耗时网络调用），失败则不写入任何 chunk
  docLog.info({ chunkCount: chunks.length }, "generating embeddings");
  const embeddings = await generateEmbeddings(
    chunks.map((c) => c.content)
  );
  if (embeddings.length !== chunks.length) {
    throw new Error(
      `embedding count mismatch: got ${embeddings.length}, expected ${chunks.length}`
    );
  }

  // chunkIndex -> embedding 映射，用于写回时按 chunkIndex 对齐
  const embeddingByIndex = new Map<number, number[]>(
    chunks.map((c, i) => [c.index, embeddings[i]])
  );

  docLog.info("persisting chunks and embeddings in a transaction");
  await prisma.$transaction(
    async (tx) => {
      // 清理可能残留的旧 chunk（同一文档重处理时幂等）
      await tx.documentChunk.deleteMany({ where: { documentId } });

      // 批量插入 chunk 记录（不含 embedding 列，该列为 Unsupported 类型）
      await tx.documentChunk.createMany({
        data: chunks.map((chunk) => ({
          documentId,
          content: chunk.content,
          chunkIndex: chunk.index,
          metadata: chunk.metadata || chunk.type ? {
            type: chunk.type,
            ...chunk.metadata,
          } : undefined,
        })),
      });

      // 读回刚插入的 chunk id，按 chunkIndex 与 embedding 对齐
      const created = await tx.documentChunk.findMany({
        where: { documentId },
        orderBy: { chunkIndex: "asc" },
        select: { id: true, chunkIndex: true },
      });
      const ids: string[] = [];
      const vectors: number[][] = [];
      for (const row of created) {
        const vec = embeddingByIndex.get(row.chunkIndex);
        if (vec) {
          ids.push(row.id);
          vectors.push(vec);
        }
      }

      // 一条 UPDATE 批量写入全部 embedding
      await storeEmbeddingsBatch(tx, ids, vectors);

      await tx.document.update({
        where: { id: documentId },
        data: {
          status: "ready",
          chunkCount: chunks.length,
          splitStrategy,
        },
      });
    },
    // 大文档写入可能超过默认 5s，适当放宽事务超时
    { timeout: 60_000, maxWait: 10_000 }
  );

  docLog.info({
    chunkCount: chunks.length,
    ...extraLogMeta,
  }, "document processing complete");
}

/**
 * 处理已上传的文档：
 * 1. 从文件 buffer 解析内容
 * 2. 按指定策略切分为多个 chunk（recursive 或 semantic）
 * 3. 为每个 chunk 生成 embedding
 * 4. 在单个事务内批量写入 chunk 与 embedding，并置为 ready
 *
 * embedding 生成（网络调用）在事务外完成，避免长时间持有事务；写入阶段
 * 用 createMany + 一条批量 UPDATE，消除逐条写的 N+1；整个过程包在一个事务里，
 * 失败时回滚，不会残留无 embedding 的孤儿 chunk。
 */
export async function processDocument(
  documentId: string,
  buffer: Buffer,
  fileType: string,
  splitStrategy: SplitStrategy = "recursive",
  isScanned: boolean = false
): Promise<void> {
  const docLog = log.child({ documentId, splitStrategy, isScanned });
  try {
    // 扫描件走 OCR 分支：用 Tesseract 识别图片中的文字
    if (isScanned && fileType === "application/pdf") {
      docLog.info("scanned PDF detected, starting OCR extraction");
      const ocrResult = await ocrScannedPdf(buffer);
      docLog.info({
        textLength: ocrResult.text.length,
        pageCount: ocrResult.pageCount,
        avgConfidence: ocrResult.averageConfidence.toFixed(3),
      }, "OCR extraction complete");

      if (ocrResult.text.trim().length === 0) {
        await prisma.document.update({
          where: { id: documentId },
          data: {
            status: "failed",
            errorMessage: "OCR 识别后未提取到任何文本内容，可能是纯图片 PDF 或图片质量过低。",
          },
        });
        return;
      }

      // OCR 文本作为纯文本处理，按段落分割
      const paragraphs = ocrResult.text
        .split(/\n\s*\n/)
        .filter(p => p.trim().length > 0);
      const chunks = paragraphs.map((content, i) => ({
        content: content.trim(),
        type: "text" as const,
        index: i,
        metadata: { ocrProcessed: true, ocrConfidence: ocrResult.averageConfidence },
      }));

      docLog.info({ chunkCount: chunks.length }, "OCR text split into chunks");
      await persistChunksAndEmbeddings(documentId, chunks, splitStrategy, docLog);
      return;
    }

    docLog.info({ fileType }, "parsing document");
    const parseResult = await parseDocumentStructured(buffer, fileType);
    docLog.info({ 
      textLength: parseResult.text.length,
      chunkCount: parseResult.chunks.length,
      tableCount: parseResult.metadata.tableCount,
    }, "document parsed with structure detection");

    // 根据策略选择切分方式
    let chunks;
    if (splitStrategy === "semantic") {
      docLog.info("splitting with semantic strategy (embedding-based)");
      // 语义切分：对全文进行 embedding 相似度分析后切分
      const semanticChunks = await semanticSplit(parseResult.text);
      // 为语义 chunk 标注类型（默认 text，因为语义切分不支持结构感知）
      chunks = semanticChunks.map((c) => ({
        ...c,
        type: "text" as const,
        metadata: { splitStrategy: "semantic" },
      }));
    } else {
      docLog.info("splitting with recursive strategy (tables protected)");
      chunks = splitStructuredChunks(parseResult.chunks);
    }
    docLog.info({ chunkCount: chunks.length }, "text split complete");

    if (chunks.length === 0) {
      const errorMsg = parseResult.text.length === 0 
        ? "PDF 解析后未提取到文本内容。可能是扫描版 PDF（图片格式），请上传文本型 PDF 文件。"
        : "文档分片后结果为空，请检查文档内容是否有效。";
      docLog.warn({ textLength: parseResult.text.length, errorMsg }, "no chunks generated from document");
      await prisma.document.update({
        where: { id: documentId },
        data: { 
          status: "failed",
          errorMessage: errorMsg,
        },
      });
      return;
    }

    await persistChunksAndEmbeddings(documentId, chunks as ProcessedChunk[], splitStrategy, docLog, {
      tableCount: parseResult.metadata.tableCount,
    });
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    docLog.error({ err: error, errorMessage }, "failed to process document");
    try {
      await prisma.document.update({
        where: { id: documentId },
        data: { 
          status: "failed",
          errorMessage: `文档处理失败: ${errorMessage}`,
        },
      });
    } catch (updateError) {
      docLog.error({ err: updateError }, "failed to update document status to failed");
    }
  }
}
