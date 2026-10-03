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
    feedback: msg.feedback as Message["feedback"],
    feedbackReason: msg.feedbackReason,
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

          // Auto-generate title for the first exchange and push it to the client
          const msgCount = await prisma.message.count({
            where: { conversationId, role: { in: ["user", "assistant"] } },
          });
          if (msgCount === 2) {
            const title = await generateConversationTitle(conversationId);
            await prisma.conversation.update({
              where: { id: conversationId },
              data: { title },
            });
            await stream.writeSSE({
              event: "title",
              data: JSON.stringify({ title }),
            });
          }

          break;
        }

        // value is a content token; JSON-encode so whitespace/newlines survive SSE
        const token = value as string;
        fullContent += token;

        await stream.writeSSE({
          event: "token",
          data: JSON.stringify(token),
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

      // Still give the conversation a title when the very first reply failed,
      // so it never stays stuck on the "New Chat" placeholder.
      try {
        const assistantCount = await prisma.message.count({
          where: { conversationId, role: "assistant" },
        });
        const conv = await prisma.conversation.findUnique({ where: { id: conversationId } });
        if (assistantCount === 0 && conv && conv.title === "New Chat") {
          const title = await generateConversationTitle(conversationId);
          await prisma.conversation.update({
            where: { id: conversationId },
            data: { title },
          });
          await stream.writeSSE({
            event: "title",
            data: JSON.stringify({ title }),
          });
        }
      } catch (titleErr) {
        log.warn({ err: titleErr, conversationId }, "fallback title generation failed");
      }
    }
  });
});

// Submit feedback for a message
chat.patch("/messages/:id/feedback", async (c) => {
  const messageId = c.req.param("id");
  const { feedback, reason } = await c.req.json<{
    feedback: "positive" | "negative" | null;
    reason?: string;
  }>();

  if (feedback !== null && feedback !== "positive" && feedback !== "negative") {
    return c.json({ success: false, error: "feedback must be 'positive', 'negative', or null" }, 400);
  }

  const message = await prisma.message.findUnique({ where: { id: messageId } });
  if (!message) {
    return c.json({ success: false, error: "Message not found" }, 404);
  }

  const updated = await prisma.message.update({
    where: { id: messageId },
    data: {
      feedback: feedback,
      feedbackReason: reason || null,
    },
  });

  log.info({ messageId, feedback, reason }, "message feedback updated");

  return c.json({
    success: true,
    data: {
      id: updated.id,
      feedback: updated.feedback,
      feedbackReason: updated.feedbackReason,
    },
  });
});

// Get feedback stats for a knowledge base
chat.get("/feedback/stats", async (c) => {
  const knowledgeBaseId = c.req.query("knowledgeBaseId");
  if (!knowledgeBaseId) {
    return c.json({ success: false, error: "knowledgeBaseId is required" }, 400);
  }

  const [positive, negative, total] = await Promise.all([
    prisma.message.count({
      where: { conversation: { knowledgeBaseId }, feedback: "positive" },
    }),
    prisma.message.count({
      where: { conversation: { knowledgeBaseId }, feedback: "negative" },
    }),
    prisma.message.count({
      where: { conversation: { knowledgeBaseId }, role: "assistant" },
    }),
  ]);

  // Get negative feedback reasons breakdown
  const negativeMessages = await prisma.message.findMany({
    where: { conversation: { knowledgeBaseId }, feedback: "negative" },
    select: { feedbackReason: true },
  });
  const reasonCounts: Record<string, number> = {};
  for (const msg of negativeMessages) {
    const r = msg.feedbackReason || "未说明";
    reasonCounts[r] = (reasonCounts[r] || 0) + 1;
  }

  return c.json({
    success: true,
    data: {
      total,
      positive,
      negative,
      noFeedback: total - positive - negative,
      satisfactionRate: total > 0 ? positive / (positive + negative || 1) : 0,
      reasonBreakdown: reasonCounts,
    },
  });
});

export default chat;
