import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import { prisma } from "../db/client.js";
import { streamChat, generateConversationTitle } from "../services/chatService.js";
import { analyzeQuery } from "../services/queryClarifier.js";
import { createChildLogger } from "../lib/logger.js";
import type { AuthEnv } from "../middleware/auth.js";
import {
  findOwnedKnowledgeBase,
  findOwnedConversation,
  findOwnedMessage,
} from "../lib/ownership.js";
import type { Message, Conversation } from "@doc-pilot/shared";

const log = createChildLogger("chat-route");

const chat = new Hono<AuthEnv>();

// 列出某个知识库的对话
chat.get("/conversations", async (c) => {
  const knowledgeBaseId = c.req.query("knowledgeBaseId");
  if (!knowledgeBaseId) {
    return c.json({ success: false, error: "knowledgeBaseId is required" }, 400);
  }

  // 数据隔离：只能查看自己知识库下的对话
  const kb = await findOwnedKnowledgeBase(c.get("userId"), knowledgeBaseId);
  if (!kb) {
    return c.json({ success: false, error: "知识库不存在" }, 404);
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

// 新建对话
chat.post("/conversations", async (c) => {
  const { knowledgeBaseId } = await c.req.json<{ knowledgeBaseId: string }>();

  if (!knowledgeBaseId) {
    return c.json({ success: false, error: "knowledgeBaseId is required" }, 400);
  }

  // 数据隔离：只能在自己知识库下新建对话
  const kb = await findOwnedKnowledgeBase(c.get("userId"), knowledgeBaseId);
  if (!kb) {
    return c.json({ success: false, error: "知识库不存在" }, 404);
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

// 删除对话
chat.delete("/conversations/:id", async (c) => {
  const id = c.req.param("id");

  // 数据隔离：只能删除自己知识库下的对话
  const result = await prisma.conversation.deleteMany({
    where: { id, knowledgeBase: { userId: c.get("userId") } },
  });
  if (result.count === 0) {
    return c.json({ success: false, error: "对话不存在" }, 404);
  }

  return c.json({ success: true });
});

// 获取某个对话的消息
chat.get("/conversations/:id/messages", async (c) => {
  const id = c.req.param("id");

  // 数据隔离：只能读取自己对话的消息
  const conversation = await findOwnedConversation(c.get("userId"), id);
  if (!conversation) {
    return c.json({ success: false, error: "对话不存在" }, 404);
  }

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

// 发送消息并获取流式响应
chat.post("/conversations/:id/messages", async (c) => {
  const conversationId = c.req.param("id");
  const { message, skipClarification } = await c.req.json<{ 
    message: string;
    skipClarification?: boolean;
  }>();

  if (!message) {
    return c.json({ success: false, error: "message is required" }, 400);
  }

  // 数据隔离：只能向自己的对话发送消息
  const ownedConversation = await findOwnedConversation(c.get("userId"), conversationId);
  if (!ownedConversation) {
    return c.json({ success: false, error: "对话不存在" }, 404);
  }

  // 如果不跳过澄清，先分析问题完整性
  if (!skipClarification) {
    try {
      const clarification = await analyzeQuery(message);
      
      if (clarification.needsClarification) {
        // 返回澄清请求给前端
        return c.json({
          success: true,
          data: {
            needsClarification: true,
            originalQuery: clarification.originalQuery,
            clarificationQuestions: clarification.clarificationQuestions,
            missingInfo: clarification.missingInfo,
          },
        });
      }
    } catch (error) {
      log.warn({ error }, "query clarification failed, proceeding with original query");
      // 澄清失败时继续处理原问题
    }
  }

  // 保存用户消息
  await prisma.message.create({
    data: {
      conversationId,
      role: "user",
      content: message,
    },
  });

  // 流式返回响应
  return streamSSE(c, async (stream) => {
    try {
      let fullContent = "";

      const generator = streamChat(conversationId, message);

      while (true) {
        const { value, done } = await generator.next();

        if (done) {
          // 生成器返回了最终值
          const result = value as { sources: any[]; tokenUsage: number };

          // 保存助手消息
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

          // 发送 sources 事件
          await stream.writeSSE({
            event: "sources",
            data: JSON.stringify(result.sources),
          });

          // 发送 done 事件
          await stream.writeSSE({
            event: "done",
            data: JSON.stringify({ messageId: assistantMsg.id }),
          });

          // 为首轮问答自动生成标题并推送给客户端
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

        // value 是一个内容 token；做 JSON 编码以保证空白/换行能在 SSE 中保留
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

      // 将一条失败消息持久化到对话历史（role: "error"）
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

      // 即便首条回复失败，也要给对话生成标题，避免一直停留在「新对话」占位文案。
      try {
        const assistantCount = await prisma.message.count({
          where: { conversationId, role: "assistant" },
        });
        const conv = await prisma.conversation.findUnique({ where: { id: conversationId } });
        if (assistantCount === 0 && conv && conv.title === "新对话") {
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

// 为某条消息提交反馈
chat.patch("/messages/:id/feedback", async (c) => {
  const messageId = c.req.param("id");
  const { feedback, reason } = await c.req.json<{
    feedback: "positive" | "negative" | null;
    reason?: string;
  }>();

  if (feedback !== null && feedback !== "positive" && feedback !== "negative") {
    return c.json({ success: false, error: "feedback must be 'positive', 'negative', or null" }, 400);
  }

  // 数据隔离：只能反馈自己对话中的消息
  const message = await findOwnedMessage(c.get("userId"), messageId);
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

// 获取某个知识库的反馈统计
chat.get("/feedback/stats", async (c) => {
  const knowledgeBaseId = c.req.query("knowledgeBaseId");
  if (!knowledgeBaseId) {
    return c.json({ success: false, error: "knowledgeBaseId is required" }, 400);
  }

  // 数据隔离：只能查看自己知识库的反馈统计
  const kb = await findOwnedKnowledgeBase(c.get("userId"), knowledgeBaseId);
  if (!kb) {
    return c.json({ success: false, error: "知识库不存在" }, 404);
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

  // 获取负面反馈原因的细分统计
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
