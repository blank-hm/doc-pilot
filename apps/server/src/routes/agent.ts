import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import { prisma } from "../db/client.js";
import { streamAgentChat } from "../agent/agentService.js";
import { authMiddleware, type AuthEnv } from "../middleware/auth.js";
import { createChildLogger } from "../lib/logger.js";

const log = createChildLogger("agent-route");

const agent = new Hono<AuthEnv>();

// Agent 路由需要认证
agent.use("/*", authMiddleware);

// ============================================================
// Agent 对话管理
// ============================================================

// 列出当前用户的 Agent 对话
agent.get("/conversations", async (c) => {
  const userId = c.get("userId");

  const conversations = await prisma.agentConversation.findMany({
    where: { userId },
    orderBy: { updatedAt: "desc" },
  });

  return c.json({
    success: true,
    data: conversations.map((conv) => ({
      id: conv.id,
      title: conv.title,
      createdAt: conv.createdAt.toISOString(),
      updatedAt: conv.updatedAt.toISOString(),
    })),
  });
});

// 新建 Agent 对话
agent.post("/conversations", async (c) => {
  const userId = c.get("userId");
  const { title } = await c.req.json<{ title?: string }>();

  const conversation = await prisma.agentConversation.create({
    data: {
      userId,
      title: title || "Agent 对话",
    },
  });

  log.info({ conversationId: conversation.id, userId }, "agent conversation created");

  return c.json(
    {
      success: true,
      data: {
        id: conversation.id,
        title: conversation.title,
        createdAt: conversation.createdAt.toISOString(),
      },
    },
    201
  );
});

// 获取对话消息历史
agent.get("/conversations/:id/messages", async (c) => {
  const userId = c.get("userId");
  const conversationId = c.req.param("id");

  // 验证对话属于当前用户
  const conversation = await prisma.agentConversation.findFirst({
    where: { id: conversationId, userId },
  });
  if (!conversation) {
    return c.json({ success: false, error: "对话不存在" }, 404);
  }

  const messages = await prisma.agentMessage.findMany({
    where: { conversationId },
    orderBy: { createdAt: "asc" },
  });

  return c.json({
    success: true,
    data: messages.map((msg) => ({
      id: msg.id,
      role: msg.role,
      content: msg.content,
      toolCalls: msg.toolCalls,
      toolCallId: msg.toolCallId,
      createdAt: msg.createdAt.toISOString(),
    })),
  });
});

// 删除 Agent 对话
agent.delete("/conversations/:id", async (c) => {
  const userId = c.get("userId");
  const conversationId = c.req.param("id");

  // 验证对话属于当前用户
  const conversation = await prisma.agentConversation.findFirst({
    where: { id: conversationId, userId },
  });
  if (!conversation) {
    return c.json({ success: false, error: "对话不存在" }, 404);
  }

  await prisma.agentConversation.delete({ where: { id: conversationId } });

  return c.json({ success: true });
});

// ============================================================
// Agent 流式对话
// ============================================================
agent.post("/conversations/:id/messages", async (c) => {
  const userId = c.get("userId");
  const conversationId = c.req.param("id");
  const { message } = await c.req.json<{ message: string }>();

  if (!message) {
    return c.json({ success: false, error: "message is required" }, 400);
  }

  // 验证对话属于当前用户
  const conversation = await prisma.agentConversation.findFirst({
    where: { id: conversationId, userId },
  });
  if (!conversation) {
    return c.json({ success: false, error: "对话不存在" }, 404);
  }

  // 保存用户消息
  await prisma.agentMessage.create({
    data: {
      conversationId,
      role: "user",
      content: message,
    },
  });

  // 流式返回 Agent 响应
  return streamSSE(c, async (stream) => {
    try {
      const generator = streamAgentChat(conversationId, message, userId);

      while (true) {
        const { value, done } = await generator.next();
        if (done) break;

        if (!value) continue;

        switch (value.type) {
          case "thinking":
            await stream.writeSSE({
              event: "thinking",
              data: JSON.stringify({ content: value.content }),
            });
            break;

          case "tool_call":
            await stream.writeSSE({
              event: "tool_call",
              data: JSON.stringify(value.toolCall),
            });
            break;

          case "token":
            await stream.writeSSE({
              event: "token",
              data: JSON.stringify(value.content),
            });
            break;

          case "done":
            await stream.writeSSE({
              event: "done",
              data: JSON.stringify({ messageId: value.messageId }),
            });
            break;
        }
      }
    } catch (error) {
      log.error({ err: error, conversationId }, "agent stream error");
      const detail = error instanceof Error ? error.message : String(error);

      await stream.writeSSE({
        event: "error",
        data: JSON.stringify({
          error: "Agent 执行失败",
          detail,
        }),
      });
    }
  });
});

export default agent;
