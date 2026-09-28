import OpenAI from "openai";
import { retrieveContext, type RetrievalResult } from "./retrievalService.js";
import { prisma } from "../db/client.js";
import { MAX_HISTORY } from "@doc-pilot/shared";
import { providerManager } from "../providers/providerManager.js";
import { createChildLogger } from "../lib/logger.js";

const log = createChildLogger("chat");

const SYSTEM_PROMPT = `你是一个知识库问答助手。请基于以下上下文回答用户的问题。
如果上下文中没有相关信息，请如实说明，不要编造答案。
回答时请引用来源文档名称。

上下文：
{context}`;

/**
 * Stream a chat response using RAG
 */
export async function* streamChat(
  conversationId: string,
  userMessage: string
): AsyncGenerator<string, { sources: RetrievalResult[]; tokenUsage: number }, void> {
  const chatLog = log.child({ conversationId });
  chatLog.info("starting chat stream");

  // 1. Get conversation and knowledge base
  const conversation = await prisma.conversation.findUnique({
    where: { id: conversationId },
    include: { knowledgeBase: true },
  });

  if (!conversation) {
    throw new Error("Conversation not found");
  }

  // 2. Retrieve relevant context
  const sources = await retrieveContext(
    userMessage,
    conversation.knowledgeBaseId
  );
  chatLog.info({ sourceCount: sources.length }, "context retrieved");

  // 3. Build context string
  const contextStr = sources
    .map((s, i) => `[${i + 1}] 来源: ${s.documentName}\n${s.content}`)
    .join("\n\n");

  // 4. Get conversation history (exclude failure/error entries from LLM context)
  const history = await prisma.message.findMany({
    where: { conversationId, role: { in: ["user", "assistant"] } },
    orderBy: { createdAt: "asc" },
    take: MAX_HISTORY * 2,
  });

  // 5. Build messages
  const messages: OpenAI.ChatCompletionMessageParam[] = [
    {
      role: "system",
      content: SYSTEM_PROMPT.replace("{context}", contextStr || "暂无相关上下文"),
    },
    ...history.map((msg) => ({
      role: msg.role as "user" | "assistant",
      content: msg.content,
    })),
    {
      role: "user",
      content: userMessage,
    },
  ];

  // 6. Stream response from active provider
  const provider = providerManager.getProvider();
  chatLog.info({ provider: provider.name }, "streaming response");
  const stream = await provider.streamChat(messages);

  let tokenUsage = 0;

  for await (const chunk of stream) {
    const content = chunk.choices[0]?.delta?.content || "";
    if (content) {
      yield content;
    }
    if (chunk.usage) {
      tokenUsage = chunk.usage.total_tokens;
    }
  }

  chatLog.info({ tokenUsage }, "chat stream complete");
  return { sources, tokenUsage };
}

/**
 * Generate a title for a conversation based on the first message
 */
export async function generateConversationTitle(
  conversationId: string
): Promise<string> {
  const titleLog = log.child({ conversationId });
  titleLog.info("generating conversation title");

  const messages = await prisma.message.findMany({
    where: { conversationId, role: { in: ["user", "assistant"] } },
    orderBy: { createdAt: "asc" },
    take: 2,
  });

  if (messages.length < 2) return "New Chat";

  const provider = providerManager.getProvider();
  const title = await provider.createChatCompletion({
    messages: [
      {
        role: "system",
        content: "请根据以下对话内容生成一个简短的标题（不超过20个字）。只返回标题，不要其他内容。",
      },
      {
        role: "user",
        content: messages[0].content,
      },
      {
        role: "assistant",
        content: messages[1].content.slice(0, 200),
      },
    ],
    maxTokens: 50,
  });

  titleLog.info({ title }, "conversation title generated");
  return title;
}
