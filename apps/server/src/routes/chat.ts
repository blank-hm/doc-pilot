import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import { prisma } from "../db/client.js";
import { streamChat, generateConversationTitle } from "../services/chatService.js";
import { createChildLogger } from "../lib/logger.js";
import type { Message, Conversation } from "@doc-pilot/shared";

const log = createChildLogger("chat-route");

const chat = new Hono();

// List conversations for a knowledge base
chat.get("/conversations", async (c) => {
  const knowledgeBaseId = c.req.query("knowledgeBaseId");
  if (!knowledgeBaseId) {
    return c.json({ success: false, error: "knowledgeBaseId is required" }, 400);
  }

  const conversations = await prisma.conversation.findMany({
    where: { knowledgeBaseId },
    orderBy: { updatedAt: "desc" },
  });

  const mapped: Conversation[] = conversations.map((conv) => ({
    id: conv.id,
    knowledgeBaseId: conv.knowledgeBaseId,
    title: conv.title,
    createdAt: conv.createdAt.toISOString(),
  }));

  return c.json({ success: true, data: mapped });
});

// Create a new conversation
chat.post("/conversations", async (c) => {
  const { knowledgeBaseId } = await c.req.json<{ knowledgeBaseId: string }>();

  if (!knowledgeBaseId) {
    return c.json({ success: false, error: "knowledgeBaseId is required" }, 400);
  }

  const conversation = await prisma.conversation.create({
    data: { knowledgeBaseId },
  });

  const mapped: Conversation = {
    id: conversation.id,
    knowledgeBaseId: conversation.knowledgeBaseId,
    title: conversation.title,
    createdAt: conversation.createdAt.toISOString(),
  };

  return c.json({ success: true, data: mapped }, 201);
});

// Delete a conversation
chat.delete("/conversations/:id", async (c) => {
  const id = c.req.param("id");

  await prisma.conversation.delete({ where: { id } });

  return c.json({ success: true });
});

// Get messages for a conversation
chat.get("/conversations/:id/messages", async (c) => {
  const id = c.req.param("id");

  const messages = await prisma.message.findMany({
    where: { conversationId: id },
    orderBy: { createdAt: "asc" },
  });

  const mapped: Message[] = messages.map((msg) => ({
    id: msg.id,
    conversationId: msg.conversationId,
    role: msg.role as Message["role"],
    content: msg.content,
    sources: msg.sources as Message["sources"],
    tokenUsage: msg.tokenUsage,
    createdAt: msg.createdAt.toISOString(),
  }));

  return c.json({ success: true, data: mapped });
});

// Send a message and get a streaming response
chat.post("/conversations/:id/messages", async (c) => {
  const conversationId = c.req.param("id");
  const { message } = await c.req.json<{ message: string }>();

  if (!message) {
    return c.json({ success: false, error: "message is required" }, 400);
  }

  // Save user message
  await prisma.message.create({
    data: {
      conversationId,
      role: "user",
      content: message,
    },
  });

  // Stream the response
  return streamSSE(c, async (stream) => {
    try {
      let fullContent = "";

      const generator = streamChat(conversationId, message);

      while (true) {
        const { value, done } = await generator.next();

        if (done) {
          // Generator returned the final value
          const result = value as { sources: any[]; tokenUsage: number };

          // Save assistant message
          const assistantMsg = await prisma.message.create({
            data: {
              conversationId,
              role: "assistant",
              content: fullContent,
              sources: result.sources.map((s) => ({
                chunkId: s.chunkId,
                documentId: s.documentId,
                documentName: s.documentName,
                content: s.content.slice(0, 200),
                score: s.score,
              })),
              tokenUsage: result.tokenUsage,
            },
          });

          // Send sources event
          await stream.writeSSE({
            event: "sources",
            data: JSON.stringify(result.sources),
          });

          // Send done event
          await stream.writeSSE({
            event: "done",
            data: JSON.stringify({ messageId: assistantMsg.id }),
          });

          // Auto-generate title for first exchange
          const msgCount = await prisma.message.count({
            where: { conversationId, role: { in: ["user", "assistant"] } },
          });
          if (msgCount === 2) {
            generateConversationTitle(conversationId).then((title) =>
              prisma.conversation.update({
                where: { id: conversationId },
                data: { title },
              })
            );
          }

          break;
        }

        // value is a content token
        const token = value as string;
        fullContent += token;

        await stream.writeSSE({
          event: "token",
          data: token,
        });
      }
    } catch (error) {
      log.error({ err: error, conversationId }, "chat stream error");
      const status = (error as { status?: number })?.status;
      const detail = error instanceof Error ? error.message : String(error);
      const userMessage = "模型调用失败，已自动重试仍未成功，请稍后再试";

      // Persist a failure message into the conversation history (role: "error")
      let messageId: string | undefined;
      const statusSuffix = status ? `（HTTP ${status}）` : "";
      const content = `⚠️ 回复生成失败：${userMessage}${statusSuffix}\n\n错误详情：${detail}`;
      try {
        const saved = await prisma.message.create({
          data: {
            conversationId,
            role: "error",
            content,
          },
        });
        messageId = saved.id;
      } catch (saveErr) {
        log.error({ err: saveErr, conversationId }, "failed to persist error message");
      }

      await stream.writeSSE({
        event: "error",
        data: JSON.stringify({
          error: userMessage,
          detail,
          status,
          messageId,
          content,
        }),
      });
    }
  });
});

export default chat;
