import { prisma } from "../db/client.js";
import { parseDocument } from "../pipeline/pdfParser.js";
import { splitText } from "../pipeline/textSplitter.js";
import { generateEmbeddings } from "./embeddingService.js";
import { storeEmbedding } from "../pipeline/vectorStore.js";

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
  try {
    // 1. Parse document to text
    const text = await parseDocument(buffer, fileType);

    // 2. Split text into chunks
    const chunks = splitText(text);

    if (chunks.length === 0) {
      await prisma.document.update({
        where: { id: documentId },
        data: { status: "failed" },
      });
      return;
    }

    // 3. Create chunk records in database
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

    // 4. Generate embeddings for all chunks
    const embeddings = await generateEmbeddings(
      chunks.map((c) => c.content)
    );

    // 5. Store embeddings
    await Promise.all(
      createdChunks.map((chunk, i) =>
        storeEmbedding(chunk.id, embeddings[i])
      )
    );

    // 6. Update document status
    await prisma.document.update({
      where: { id: documentId },
      data: {
        status: "ready",
        chunkCount: chunks.length,
      },
    });
  } catch (error) {
    console.error(`Failed to process document ${documentId}:`, error);
    await prisma.document.update({
      where: { id: documentId },
      data: { status: "failed" },
    });
  }
}
