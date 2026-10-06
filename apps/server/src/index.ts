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
import { optionalAuthMiddleware, type AuthEnv } from "./middleware/auth.js";
import { logger } from "./lib/logger.js";

const app = new Hono<AuthEnv>();

// 错误处理
setupErrorHandler(app);

// 中间件
app.use("/*", cors());
app.use("/*", optionalAuthMiddleware);
app.use("/*", requestLogger);

/**
 * 获取或创建默认用户（过渡期方案）。
 * 认证系统上线前，使用默认系统用户保证现有功能不受影响。
 */
async function getOrCreateDefaultUser(): Promise<string> {
  const defaultEmail = "system@doc-pilot.local";
  let user = await prisma.user.findUnique({ where: { email: defaultEmail } });
  if (!user) {
    user = await prisma.user.create({
      data: {
        email: defaultEmail,
        name: "系统用户",
        passwordHash: "no-login",
      },
    });
  }
  return user.id;
}

// 路由
app.route("/api/health", health);
app.route("/api/documents", documents);
app.route("/api/chat", chat);
app.route("/api/config", config);
app.route("/api/logs", logs);
app.route("/api/eval", evalRoutes);
app.route("/api/auth", auth);
app.route("/api/agent", agent);
app.route("/api/admin", admin);

// 知识库增删改查
app.get("/api/knowledge-bases", async (c) => {
  // 如果有认证用户，只返回该用户的知识库；否则返回所有
  const userId = c.get("userId");
  const where = userId ? { userId } : {};

  const bases = await prisma.knowledgeBase.findMany({
    where,
    orderBy: { createdAt: "desc" },
  });

  const mapped = bases.map((kb) => ({
    id: kb.id,
    name: kb.name,
    description: kb.description,
    createdAt: kb.createdAt.toISOString(),
  }));

  return c.json({ success: true, data: mapped });
});

app.post("/api/knowledge-bases", async (c) => {
  const { name, description } = await c.req.json<{
    name: string;
    description?: string;
  }>();

  if (!name) {
    return c.json({ success: false, error: "name is required" }, 400);
  }

  // 使用认证用户或默认系统用户
  const userId = c.get("userId") || (await getOrCreateDefaultUser());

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
  await prisma.knowledgeBase.delete({ where: { id } });
  return c.json({ success: true });
});

// 启动服务器
const port = parseInt(process.env.PORT || "4000", 10);

logger.info({ port }, `Doc Pilot Server running on http://localhost:${port}`);

serve({
  fetch: app.fetch,
  port,
});

export default app;
