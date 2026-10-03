import { prisma } from "../db/client.js";
import { parseDocument } from "../pipeline/pdfParser.js";
import { splitText } from "../pipeline/textSplitter.js";
import { generateEmbeddings } from "./embeddingService.js";
import { storeEmbeddingsBatch } from "../pipeline/vectorStore.js";
import { createChildLogger } from "../lib/logger.js";

const log = createChildLogger("documentProcessor");

/**
 * 处理已上传的文档：
 * 1. 从文件 buffer 解析内容
 * 2. 切分为多个 chunk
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
  fileType: string
): Promise<void> {
  const docLog = log.child({ documentId });
  try {
    docLog.info({ fileType }, "parsing document");
    const text = await parseDocument(buffer, fileType);
    docLog.info({ textLength: text.length }, "document parsed");

    docLog.info("splitting text into chunks");
    const chunks = splitText(text);
    docLog.info({ chunkCount: chunks.length }, "text split complete");

    if (chunks.length === 0) {
      await prisma.document.update({
        where: { id: documentId },
        data: { status: "failed" },
      });
      return;
    }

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
          },
        });
      },
      // 大文档写入可能超过默认 5s，适当放宽事务超时
      { timeout: 60_000, maxWait: 10_000 }
    );

    docLog.info({ chunkCount: chunks.length }, "document processing complete");
  } catch (error) {
    docLog.error({ err: error }, "failed to process document");
    try {
      await prisma.document.update({
        where: { id: documentId },
        data: { status: "failed" },
      });
    } catch (updateError) {
      docLog.error({ err: updateError }, "failed to update document status to failed");
    }
  }
}
