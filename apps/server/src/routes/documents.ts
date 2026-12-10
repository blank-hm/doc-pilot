import { Hono } from "hono";
import { prisma } from "../db/client.js";
import { processDocument } from "../services/documentProcessor.js";
import { createChildLogger } from "../lib/logger.js";
import { detectScannedPdf } from "../pipeline/pdfScannerDetector.js";
import { type FileUploadEnv } from "../middleware/file-upload.js";
import type { AuthEnv } from "../middleware/auth.js";
import { findOwnedKnowledgeBase } from "../lib/ownership.js";
import {
  SUPPORTED_FILE_TYPES,
  MAX_FILE_SIZE,
  SPLIT_STRATEGIES,
  type Document,
  type SplitStrategy,
} from "@doc-pilot/shared";

const log = createChildLogger("documents-route");

const documents = new Hono<FileUploadEnv & AuthEnv>();

// 列出某个知识库的文档
documents.get("/", async (c) => {
  const knowledgeBaseId = c.req.query("knowledgeBaseId");
  if (!knowledgeBaseId) {
    return c.json({ success: false, error: "knowledgeBaseId is required" }, 400);
  }

  // 数据隔离：只能访问自己知识库下的文档
  const kb = await findOwnedKnowledgeBase(c.get("userId"), knowledgeBaseId);
  if (!kb) {
    return c.json({ success: false, error: "知识库不存在" }, 404);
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
    errorMessage: doc.errorMessage,
    splitStrategy: doc.splitStrategy as SplitStrategy,
    chunkCount: doc.chunkCount,
    createdAt: doc.createdAt.toISOString(),
  }));

  return c.json({ success: true, data: mapped });
});

// 上传并处理文档
documents.post("/upload", async (c) => {
  // 从中间件获取文件数据和表单字段
  const fileData = c.get("fileData") as {
    buffer: Buffer;
    originalName: string;
    mimeType: string;
    size: number;
  } | undefined;

  const uploadFields = c.get("uploadFields") as {
    knowledgeBaseId: string;
    splitStrategy: string;
  } | undefined;

  const knowledgeBaseId = uploadFields?.knowledgeBaseId;
  const splitStrategy = uploadFields?.splitStrategy || SPLIT_STRATEGIES.RECURSIVE;

  if (!fileData || !knowledgeBaseId) {
    return c.json({ success: false, error: "file and knowledgeBaseId are required" }, 400);
  }

  // 数据隔离：只能向自己的知识库上传文档
  const kb = await findOwnedKnowledgeBase(c.get("userId"), knowledgeBaseId);
  if (!kb) {
    return c.json({ success: false, error: "知识库不存在" }, 404);
  }

  const buffer = fileData.buffer;

  // 构造 file 对象用于后续处理
  const file = {
    name: fileData.originalName,
    type: fileData.mimeType,
    size: fileData.size,
  } as File;

  // 校验切分策略
  const validStrategies = Object.values(SPLIT_STRATEGIES);
  if (!validStrategies.includes(splitStrategy as any)) {
    return c.json(
      { success: false, error: `Invalid splitStrategy: ${splitStrategy}. Must be one of: ${validStrategies.join(", ")}` },
      400
    );
  }

  // 校验文件类型：仅允许 PDF / Markdown / 纯文本（与 parseDocument 支持范围一致）
  // 浏览器打印导出的 PDF 可能 file.type 为空，根据扩展名做 fallback
  const ext = file.name.split(".").pop()?.toLowerCase();
  const mimeFromExt: Record<string, string> = {
    pdf: "application/pdf",
    md: "text/markdown",
    txt: "text/plain",
  };
  const effectiveType = file.type || (ext ? mimeFromExt[ext] : "") || "";
  
  log.info({ fileName: file.name, fileType: file.type, ext, effectiveType }, "file type check");

  if (!(SUPPORTED_FILE_TYPES as readonly string[]).includes(effectiveType)) {
    return c.json(
      { success: false, error: `Unsupported file type: ${effectiveType || "unknown"}（${file.name}）` },
      415
    );
  }

  // 校验文件大小：超过上限直接拒绝，避免大文件读入内存造成 OOM
  if (file.size > MAX_FILE_SIZE) {
    return c.json(
      {
        success: false,
        error: `File too large: ${file.size} bytes (max ${MAX_FILE_SIZE} bytes)`,
      },
      413
    );
  }

  log.info({ 
    fileName: file.name, 
    fileSize: file.size, 
    bufferLength: buffer.length,
    headerHex: buffer.slice(0, 10).toString("hex")
  }, "file converted to buffer");

  // PDF 扫描件检测：检测是否为扫描件（纯图片），后续走 OCR 识别流程
  let isScannedPdf = false;
  if (effectiveType === "application/pdf") {
    log.info({ fileSize: buffer.length, fileName: file.name }, "starting PDF scan detection");
    const scanResult = await detectScannedPdf(buffer);
    log.info({ scanResult }, "PDF scan detection result");
    if (scanResult.confidence >= 0.9) {
      isScannedPdf = true;
      log.info(
        { filename: file.name, confidence: scanResult.confidence, reason: scanResult.reason },
        "scanned PDF detected, will use OCR processing"
      );
    }
  }

  // 创建文档记录
  const doc = await prisma.document.create({
    data: {
      knowledgeBaseId,
      filename: file.name,
      fileType: effectiveType,
      fileSize: file.size,
      status: "processing",
      splitStrategy,
    },
  });

  // 异步处理（不阻塞响应）：扫描件传递 isScanned 标记，走 OCR 识别流程
  processDocument(doc.id, buffer, effectiveType, splitStrategy as SplitStrategy, isScannedPdf).catch((err) =>
    log.error({ err, documentId: doc.id }, "async document processing failed")
  );

  const mapped: Document = {
    id: doc.id,
    knowledgeBaseId: doc.knowledgeBaseId,
    filename: doc.filename,
    fileType: doc.fileType,
    fileSize: doc.fileSize,
    status: doc.status as Document["status"],
    errorMessage: doc.errorMessage,
    splitStrategy: doc.splitStrategy as SplitStrategy,
    chunkCount: doc.chunkCount,
    createdAt: doc.createdAt.toISOString(),
  };

  return c.json({ success: true, data: mapped }, 201);
});

// 删除文档
documents.delete("/:id", async (c) => {
  const id = c.req.param("id");

  // 数据隔离：只能删除自己知识库下的文档
  const result = await prisma.document.deleteMany({
    where: { id, knowledgeBase: { userId: c.get("userId") } },
  });
  if (result.count === 0) {
    return c.json({ success: false, error: "Document not found" }, 404);
  }

  return c.json({ success: true });
});

// 获取某个文档的分块及统计信息
documents.get("/:id/chunks", async (c) => {
  const documentId = c.req.param("id");

  const doc = await prisma.document.findFirst({
    where: { id: documentId, knowledgeBase: { userId: c.get("userId") } },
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

  // 通过原生查询检查 embedding 状态
  const embeddingStatus = await prisma.$queryRawUnsafe<{ id: string; has_embedding: boolean }[]>(
    `SELECT id, (embedding IS NOT NULL) as has_embedding FROM document_chunks WHERE document_id = $1 ORDER BY chunk_index ASC`,
    documentId
  );
  const embeddingMap = new Map(embeddingStatus.map((e) => [e.id, e.has_embedding]));

  // 计算统计信息
  const charLengths = chunks.map((ch) => ch.content.length);
  const totalChars = charLengths.reduce((a, b) => a + b, 0);
  const avgChars = chunks.length > 0 ? Math.round(totalChars / chunks.length) : 0;
  const maxChars = charLengths.length > 0 ? Math.max(...charLengths) : 0;
  const minChars = charLengths.length > 0 ? Math.min(...charLengths) : 0;

  // 估算 token（中日韩约 1 token/字，拉丁约 1 token/4 字符）
  const estimateTokens = (text: string): number => {
    const cjk = (text.match(/[\u4e00-\u9fa5]/g) || []).length;
    const latin = text.length - cjk;
    return Math.round(cjk + latin / 4);
  };

  const tokenCounts = chunks.map((ch) => estimateTokens(ch.content));
  const totalTokens = tokenCounts.reduce((a, b) => a + b, 0);
  const avgTokens = chunks.length > 0 ? Math.round(totalTokens / chunks.length) : 0;

  // 用于可视化的长度分布分桶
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
