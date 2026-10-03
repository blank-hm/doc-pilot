import { Hono } from "hono";
import { prisma } from "../db/client.js";
import { processDocument } from "../services/documentProcessor.js";
import { createChildLogger } from "../lib/logger.js";
import type { Document } from "@doc-pilot/shared";

const log = createChildLogger("documents-route");

const documents = new Hono();

// List documents for a knowledge base
documents.get("/", async (c) => {
  const knowledgeBaseId = c.req.query("knowledgeBaseId");
  if (!knowledgeBaseId) {
    return c.json({ success: false, error: "knowledgeBaseId is required" }, 400);
  }

  const docs = await prisma.document.findMany({
    where: { knowledgeBaseId },
    orderBy: { createdAt: "desc" },
  });

  const mapped: Document[] = docs.map((doc) => ({
    id: doc.id,
    knowledgeBaseId: doc.knowledgeBaseId,
    filename: doc.filename,
    fileType: doc.fileType,
    fileSize: doc.fileSize,
    status: doc.status as Document["status"],
    chunkCount: doc.chunkCount,
    createdAt: doc.createdAt.toISOString(),
  }));

  return c.json({ success: true, data: mapped });
});

// Upload and process a document
documents.post("/upload", async (c) => {
  const body = await c.req.parseBody();
  const file = body["file"] as File;
  const knowledgeBaseId = body["knowledgeBaseId"] as string;

  if (!file || !knowledgeBaseId) {
    return c.json({ success: false, error: "file and knowledgeBaseId are required" }, 400);
  }

  // Create document record
  const doc = await prisma.document.create({
    data: {
      knowledgeBaseId,
      filename: file.name,
      fileType: file.type,
      fileSize: file.size,
      status: "processing",
    },
  });

  // Convert file to buffer
  const arrayBuffer = await file.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);

  // Process asynchronously (don't block the response)
  processDocument(doc.id, buffer, file.type).catch((err) =>
    log.error({ err, documentId: doc.id }, "async document processing failed")
  );

  const mapped: Document = {
    id: doc.id,
    knowledgeBaseId: doc.knowledgeBaseId,
    filename: doc.filename,
    fileType: doc.fileType,
    fileSize: doc.fileSize,
    status: doc.status as Document["status"],
    chunkCount: doc.chunkCount,
    createdAt: doc.createdAt.toISOString(),
  };

  return c.json({ success: true, data: mapped }, 201);
});

// Delete a document
documents.delete("/:id", async (c) => {
  const id = c.req.param("id");

  await prisma.document.delete({
    where: { id },
  });

  return c.json({ success: true });
});

// Get chunks for a document with statistics
documents.get("/:id/chunks", async (c) => {
  const documentId = c.req.param("id");

  const doc = await prisma.document.findUnique({
    where: { id: documentId },
    select: { id: true, filename: true, fileType: true, fileSize: true, status: true, chunkCount: true },
  });

  if (!doc) {
    return c.json({ success: false, error: "Document not found" }, 404);
  }

  const chunks = await prisma.documentChunk.findMany({
    where: { documentId },
    orderBy: { chunkIndex: "asc" },
    select: { id: true, content: true, chunkIndex: true, metadata: true, createdAt: true },
  });

  // Check embedding status via raw query
  const embeddingStatus = await prisma.$queryRawUnsafe<{ id: string; has_embedding: boolean }[]>(
    `SELECT id, (embedding IS NOT NULL) as has_embedding FROM document_chunks WHERE document_id = $1 ORDER BY chunk_index ASC`,
    documentId
  );
  const embeddingMap = new Map(embeddingStatus.map((e) => [e.id, e.has_embedding]));

  // Compute statistics
  const charLengths = chunks.map((ch) => ch.content.length);
  const totalChars = charLengths.reduce((a, b) => a + b, 0);
  const avgChars = chunks.length > 0 ? Math.round(totalChars / chunks.length) : 0;
  const maxChars = charLengths.length > 0 ? Math.max(...charLengths) : 0;
  const minChars = charLengths.length > 0 ? Math.min(...charLengths) : 0;

  // Estimate tokens (CJK ~1 token/char, Latin ~1 token/4 chars)
  const estimateTokens = (text: string): number => {
    const cjk = (text.match(/[\u4e00-\u9fa5]/g) || []).length;
    const latin = text.length - cjk;
    return Math.round(cjk + latin / 4);
  };

  const tokenCounts = chunks.map((ch) => estimateTokens(ch.content));
  const totalTokens = tokenCounts.reduce((a, b) => a + b, 0);
  const avgTokens = chunks.length > 0 ? Math.round(totalTokens / chunks.length) : 0;

  // Length distribution buckets for visualization
  const buckets = [0, 100, 200, 300, 400, 500, 600, 800, 1000, Infinity];
  const distribution: { range: string; count: number }[] = [];
  for (let i = 0; i < buckets.length - 1; i++) {
    const count = charLengths.filter(
      (len) => len >= buckets[i] && len < buckets[i + 1]
    ).length;
    if (count > 0 || i < 6) {
      distribution.push({
        range: buckets[i + 1] === Infinity ? `${buckets[i]}+` : `${buckets[i]}-${buckets[i + 1]}`,
        count,
      });
    }
  }

  const embeddedCount = embeddingStatus.filter((e) => e.has_embedding).length;

  const mappedChunks = chunks.map((ch, i) => ({
    id: ch.id,
    chunkIndex: ch.chunkIndex,
    content: ch.content,
    charCount: ch.content.length,
    tokenEstimate: tokenCounts[i],
    hasEmbedding: embeddingMap.get(ch.id) ?? false,
    metadata: ch.metadata,
    createdAt: ch.createdAt.toISOString(),
  }));

  return c.json({
    success: true,
    data: {
      document: doc,
      chunks: mappedChunks,
      stats: {
        totalChunks: chunks.length,
        totalChars,
        avgChars,
        maxChars,
        minChars,
        totalTokens,
        avgTokens,
        embeddedCount,
        embeddingCoverage: chunks.length > 0 ? embeddedCount / chunks.length : 0,
        distribution,
      },
    },
  });
});

export default documents;
