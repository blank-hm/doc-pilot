import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { cors } from "hono/cors";

import health from "./routes/health.js";
import documents from "./routes/documents.js";
import chat from "./routes/chat.js";
import config from "./routes/config.js";
import logs from "./routes/logs.js";
import evalRoutes from "./routes/eval.js";
import auth from "./routes/auth.js";
import agent from "./routes/agent.js";
import admin from "./routes/admin.js";
import { prisma } from "./db/client.js";
import { requestLogger } from "./middleware/request-logger.js";
import { setupErrorHandler } from "./middleware/error-handler.js";
import { authMiddleware, type AuthEnv } from "./middleware/auth.js";
import { fileUploadMiddleware } from "./middleware/file-upload.js";
import { logger } from "./lib/logger.js";

const app = new Hono<AuthEnv>();

// 错误处理
setupErrorHandler(app);

// 中间件
app.use("/*", cors());

/**
 * 公开路径：无需登录即可访问（健康检查 + 登录注册）。
 * 其余所有 API 一律要求有效 JWT，未登录返回 401。
 */
const PUBLIC_PATHS = new Set([
  "/api/health",
  "/api/health/db",
  "/api/auth/login",
  "/api/auth/register",
]);

app.use("/api/*", async (c, next) => {
  // CORS 预检请求不校验登录态
  if (c.req.method === "OPTIONS" || PUBLIC_PATHS.has(c.req.path)) {
    return next();
  }
  return authMiddleware(c, next);
});

// 文件上传中间件（必须在 requestLogger 之前，因为 requestLogger 会读取请求体）
app.use("/api/documents/upload", fileUploadMiddleware);

app.use("/*", requestLogger);

/**
 * 健康检查
 */
app.route("/api/health", health);

/**
 * 知识库 CRUD
 */
app.get("/api/knowledge-bases", async (c) => {
  // 数据隔离：仅返回当前用户拥有的知识库
  const userId = c.get("userId");
  const kbs = await prisma.knowledgeBase.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
  });

  const data = kbs.map((kb) => ({
    id: kb.id,
    name: kb.name,
    description: kb.description,
    createdAt: kb.createdAt.toISOString(),
  }));

  return c.json({ success: true, data });
});

app.post("/api/knowledge-bases", async (c) => {
  const userId = c.get("userId");
  if (!userId) {
    return c.json({ success: false, error: "未提供认证令牌" }, 401);
  }

  const body = await c.req.json();
  const { name, description } = body;

  if (!name) {
    return c.json({ success: false, error: "name is required" }, 400);
  }

  const kb = await prisma.knowledgeBase.create({
    data: { name, description, userId },
  });

  return c.json(
    {
      success: true,
      data: {
        id: kb.id,
        name: kb.name,
        description: kb.description,
        createdAt: kb.createdAt.toISOString(),
      },
    },
    201
  );
});

app.delete("/api/knowledge-bases/:id", async (c) => {
  const id = c.req.param("id");
  const userId = c.get("userId");

  // 数据隔离：只能删除自己的知识库（deleteMany 便于原子地限定归属条件）
  const result = await prisma.knowledgeBase.deleteMany({
    where: { id, userId },
  });
  if (result.count === 0) {
    return c.json({ success: false, error: "知识库不存在" }, 404);
  }

  return c.json({ success: true });
});

/**
 * 文档管理
 */
app.route("/api/documents", documents);

/**
 * 对话（RAG 检索 + LLM 生成）
 */
app.route("/api/chat", chat);

/**
 * 配置（前端运行时配置）
 */
app.route("/api/config", config);

/**
 * 日志查询
 */
app.route("/api/logs", logs);

/**
 * 评估系统
 */
app.route("/api/eval", evalRoutes);

/**
 * 认证
 */
app.route("/api/auth", auth);

/**
 * Agent 智能体
 */
app.route("/api/agent", agent);

/**
 * 管理员
 */
app.route("/api/admin", admin);

// 启动服务器
const port = parseInt(process.env.PORT || "4000", 10);

logger.info({ port }, `Doc Pilot Server running on http://localhost:${port}`);

serve({
  fetch: app.fetch,
  port,
});

export default app;
