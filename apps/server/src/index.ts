import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { cors } from "hono/cors";

import health from "./routes/health.js";
import documents from "./routes/documents.js";
import chat from "./routes/chat.js";
import config from "./routes/config.js";
import logs from "./routes/logs.js";
import evalRoutes from "./routes/eval.js";
import { prisma } from "./db/client.js";
import { requestLogger } from "./middleware/request-logger.js";
import { setupErrorHandler } from "./middleware/error-handler.js";
import { logger } from "./lib/logger.js";

const app = new Hono();

// Error handling
setupErrorHandler(app);

// Middleware
app.use("/*", cors());
app.use("/*", requestLogger);

// Routes
app.route("/api/health", health);
app.route("/api/documents", documents);
app.route("/api/chat", chat);
app.route("/api/config", config);
app.route("/api/logs", logs);
app.route("/api/eval", evalRoutes);

// Knowledge bases CRUD
app.get("/api/knowledge-bases", async (c) => {
  const bases = await prisma.knowledgeBase.findMany({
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

  const kb = await prisma.knowledgeBase.create({
    data: { name, description },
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

// Start server
const port = parseInt(process.env.PORT || "4000", 10);

logger.info({ port }, `Doc Pilot Server running on http://localhost:${port}`);

serve({
  fetch: app.fetch,
  port,
});

export default app;
