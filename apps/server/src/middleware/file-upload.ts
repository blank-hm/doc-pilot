import { createMiddleware } from "hono/factory";
import formidable from "formidable";
import fs from "fs";
import os from "os";
import path from "path";
import { createChildLogger } from "../lib/logger.js";

const log = createChildLogger("file-upload");

// 创建临时目录存储上传文件
const uploadTempDir = fs.mkdtempSync(path.join(os.tmpdir(), "doc-pilot-uploads-"));

/**
 * 文件上传中间件的上下文变量类型
 */
export type FileUploadEnv = {
  Variables: {
    fileData: {
      buffer: Buffer;
      originalName: string;
      mimeType: string;
      size: number;
    };
    uploadFields: {
      knowledgeBaseId: string;
      splitStrategy: string;
    };
  };
};

/**
 * 文件上传中间件
 * 使用 formidable 处理 multipart 表单，避免 Hono parseBody 的二进制数据损坏问题
 */
export const fileUploadMiddleware = createMiddleware<FileUploadEnv>(async (c, next) => {
  // 仅拦截文件上传请求
  if (c.req.path !== "/api/documents/upload" || c.req.method !== "POST") {
    return next();
  }

  const incoming = (c.env as any).incoming;
  if (!incoming) {
    return c.json({ success: false, error: "Cannot access raw request" }, 500);
  }

  const form = formidable({
    multiples: false,
    keepExtensions: true,
    uploadDir: uploadTempDir,
    maxFileSize: 50 * 1024 * 1024, // 50MB
  });

  try {
    const [fields, files] = await form.parse(incoming);
    const file = files.file?.[0];

    if (!file) {
      return c.json({ success: false, error: "file is required" }, 400);
    }

    // 读取文件到 buffer
    const fileBuffer = fs.readFileSync(file.filepath);

    // 清理临时文件
    fs.unlinkSync(file.filepath);

    // 将文件数据存储在 context 中
    c.set("fileData", {
      buffer: fileBuffer,
      originalName: file.originalFilename || "unknown.pdf",
      mimeType: file.mimetype || "application/pdf",
      size: fileBuffer.length,
    });

    c.set("uploadFields", {
      knowledgeBaseId: fields.knowledgeBaseId?.[0] || "",
      splitStrategy: fields.splitStrategy?.[0] || "recursive",
    });

    log.info(
      {
        fileName: file.originalFilename,
        fileSize: fileBuffer.length,
        mimeType: file.mimetype,
      },
      "file uploaded via middleware"
    );

    return next();
  } catch (error) {
    log.error({ error }, "file upload middleware error");
    return c.json({ success: false, error: "File upload failed" }, 500);
  }
});
