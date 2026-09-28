import { prisma } from "../db/client.js";
import { parseDocument } from "../pipeline/pdfParser.js";
import { splitText } from "../pipeline/textSplitter.js";
import { generateEmbeddings } from "./embeddingService.js";
import { storeEmbedding } from "../pipeline/vectorStore.js";
import { createChildLogger } from "../lib/logger.js";

const log = createChildLogger("documentProcessor");

/**
 * Process an uploaded document:
 * 1. Parse content from file buffer
 * 2. Split into chunks
 * 3. Generate embeddings for each chunk
 * 4. Store chunks with embeddings in database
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

    docLog.info("creating chunk records in database");
    const createdChunks = await Promise.all(
      chunks.map((chunk) =>
        prisma.documentChunk.create({
          data: {
            documentId,
            content: chunk.content,
            chunkIndex: chunk.index,
          },
        })
      )
    );

    docLog.info({ chunkCount: chunks.length }, "generating embeddings");
    const embeddings = await generateEmbeddings(
      chunks.map((c) => c.content)
    );

    docLog.info("storing embeddings in vector store");
    await Promise.all(
      createdChunks.map((chunk, i) =>
        storeEmbedding(chunk.id, embeddings[i])
      )
    );

    docLog.info({ chunkCount: chunks.length }, "document processing complete");
    await prisma.document.update({
      where: { id: documentId },
      data: {
        status: "ready",
        chunkCount: chunks.length,
      },
    });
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
