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
    console.log(`[Document ${documentId}] Step 1: Parsing document (type: ${fileType})...`);
    const text = await parseDocument(buffer, fileType);
    console.log(`[Document ${documentId}] Parsed ${text.length} characters`);

    // 2. Split text into chunks
    console.log(`[Document ${documentId}] Step 2: Splitting text...`);
    const chunks = splitText(text);
    console.log(`[Document ${documentId}] Split into ${chunks.length} chunks`);

    if (chunks.length === 0) {
      await prisma.document.update({
        where: { id: documentId },
        data: { status: "failed" },
      });
      return;
    }

    // 3. Create chunk records in database
    console.log(`[Document ${documentId}] Step 3: Creating chunk records...`);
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
    console.log(`[Document ${documentId}] Step 4: Generating embeddings for ${chunks.length} chunks...`);
    const embeddings = await generateEmbeddings(
      chunks.map((c) => c.content)
    );

    // 5. Store embeddings
    console.log(`[Document ${documentId}] Step 5: Storing embeddings...`);
    await Promise.all(
      createdChunks.map((chunk, i) =>
        storeEmbedding(chunk.id, embeddings[i])
      )
    );

    // 6. Update document status
    console.log(`[Document ${documentId}] Step 6: Updating document status to ready`);
    await prisma.document.update({
      where: { id: documentId },
      data: {
        status: "ready",
        chunkCount: chunks.length,
      },
    });
  } catch (error) {
    console.error(`Failed to process document ${documentId}:`, error);
    try {
      await prisma.document.update({
        where: { id: documentId },
        data: { status: "failed" },
      });
    } catch (updateError) {
      console.error(`Failed to update document ${documentId} status to failed:`, updateError);
    }
  }
}
