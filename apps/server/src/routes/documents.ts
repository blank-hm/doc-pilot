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

export default documents;
