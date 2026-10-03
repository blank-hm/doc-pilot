import OpenAI from "openai";
import { retrieveContext, type RetrievalResult } from "./retrievalService.js";
import { prisma } from "../db/client.js";
import { MAX_HISTORY, stripMarkdown } from "@doc-pilot/shared";
import { providerManager } from "../providers/providerManager.js";
import { createChildLogger } from "../lib/logger.js";
import { recordLlmCall } from "../lib/observability.js";

const log = createChildLogger("chat");

const SYSTEM_PROMPT = `你是一个知识库问答助手。请基于以下上下文回答用户的问题。
如果上下文中没有相关信息，请如实说明，不要编造答案。
回答时请引用来源文档名称。

上下文：
{context}`;

const CONDENSE_SYSTEM_PROMPT = `你是检索查询改写助手。请根据对话历史，把用户最新的问题改写成一个不依赖上下文、可独立用于检索的完整问题。
要求：
- 补全指代（如“它”“这个”“第二点”等）与省略信息。
- 只输出改写后的问题本身，不要任何解释、前缀或引号。
- 如果最新问题本身已经足够独立，直接原样输出。`;

type HistoryMessage = { role: string; content: string };

/**
 * Rewrite a follow-up question into a standalone retrieval query using the
 * recent conversation history (multi-turn coreference resolution).
 *
 * Pure vector/keyword retrieval on a raw follow-up like "那第二点呢?" fails
 * because it lacks context. We condense it first. Skipped for the first turn
 * (no history) to avoid an extra LLM call; any failure falls back to the
 * original query so retrieval is never blocked.
 */
async function condenseQuery(
  userMessage: string,
  history: HistoryMessage[],
  conversationId: string
): Promise<string> {
  if (history.length === 0) return userMessage;

  const provider = providerManager.getProvider();
  const recent = history.slice(-6);
  const transcript = recent
    .map((m) => `${m.role === "user" ? "用户" : "助手"}: ${m.content.slice(0, 300)}`)
    .join("\n");
  const promptText = `对话历史：\n${transcript}\n\n用户最新问题：${userMessage}\n\n改写后的独立问题：`;

  const start = Date.now();
  try {
    const rewritten = await provider.createChatCompletion({
      messages: [
        { role: "system", content: CONDENSE_SYSTEM_PROMPT },
        { role: "user", content: promptText },
      ],
      maxTokens: 100,
    });
    const result = rewritten.trim();
    recordLlmCall({
      provider: provider.name,
      model: provider.chatModel,
      operation: "query-rewrite",
      latencyMs: Date.now() - start,
      conversationId,
      promptText,
      completionText: result,
      status: "success",
    });
    return result || userMessage;
  } catch (err) {
    recordLlmCall({
      provider: provider.name,
      model: provider.chatModel,
      operation: "query-rewrite",
      latencyMs: Date.now() - start,
      conversationId,
      promptText,
      status: "error",
      error: err instanceof Error ? err.message : String(err),
    });
    log.warn({ err, conversationId }, "query condensation failed, using original query");
    return userMessage;
  }
}

/**
 * Stream a chat response using RAG.
 * Pipeline: load history → condense follow-up query → hybrid retrieval →
 * build prompt → stream from the active provider, recording observability.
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

  // 2. Load history first (also reused for query condensation below).
  //    Error/failure entries are excluded from LLM context.
  const history = await prisma.message.findMany({
    where: { conversationId, role: { in: ["user", "assistant"] } },
    orderBy: { createdAt: "asc" },
    take: MAX_HISTORY * 2,
  });

  // 3. Condense a follow-up question into a standalone retrieval query
  const retrievalQuery = await condenseQuery(userMessage, history, conversationId);
  if (retrievalQuery !== userMessage) {
    chatLog.info(
      { original: userMessage, rewritten: retrievalQuery },
      "query condensed for retrieval"
    );
  }

  // 4. Hybrid retrieval using the condensed query
  const sources = await retrieveContext(retrievalQuery, conversation.knowledgeBaseId);
  chatLog.info({ sourceCount: sources.length }, "context retrieved");

  // 5. Build context string
  const contextStr = sources
    .map((s, i) => `[${i + 1}] 来源: ${s.documentName}\n${s.content}`)
    .join("\n\n");

  // 6. Build messages (the LLM sees the ORIGINAL user message, not the rewrite)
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

  // 7. Stream response from active provider
  const provider = providerManager.getProvider();
  chatLog.info({ provider: provider.name }, "streaming response");
  const start = Date.now();
  const stream = await provider.streamChat(messages);

  let reportedTokens = 0;
  let assistantText = "";

  for await (const chunk of stream) {
    const content = chunk.choices[0]?.delta?.content || "";
    if (content) {
      assistantText += content;
      yield content;
    }
    if (chunk.usage) {
      reportedTokens = chunk.usage.total_tokens;
    }
  }
  const latencyMs = Date.now() - start;

  // 8. Observability: record the chat call (token usage + latency + cost)
  const promptText = messages
    .map((m) => (typeof m.content === "string" ? m.content : ""))
    .join("\n");
  const trace = recordLlmCall({
    provider: provider.name,
    model: provider.chatModel,
    operation: "chat",
    latencyMs,
    conversationId,
    totalTokens: reportedTokens || undefined,
    promptText,
    completionText: assistantText,
    status: "success",
    meta: { sourceCount: sources.length, queryRewritten: retrievalQuery !== userMessage },
  });

  chatLog.info(
    { tokenUsage: trace.totalTokens, latencyMs, estimatedCostUsd: trace.estimatedCostUsd },
    "chat stream complete"
  );
  return { sources, tokenUsage: trace.totalTokens };
}

/**
 * Truncate by Unicode code points instead of UTF-16 code units, so surrogate
 * pairs (e.g. emoji) are never split into lone surrogates at the boundary.
 */
function truncateChars(text: string, max: number): string {
  return [...text].slice(0, max).join("");
}

/**
 * Generate a title for a conversation.
 *
 * Uses the first user turn (and the assistant reply when available) to ask the
 * model for a short title. It never falls back to the "New Chat" placeholder
 * once the user has said something: if there are no messages yet, or the model
 * call fails/returns empty, a title is derived from the first message content
 * so every conversation gets a meaningful title.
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

  // Fallback derived from the first available content, so we never surface the
  // "New Chat" placeholder once the user has actually said something.
  const fallback = messages.length
    ? truncateChars(stripMarkdown(messages[0].content), 20) || "New Chat"
    : "New Chat";

  if (messages.length === 0) return fallback;

  const provider = providerManager.getProvider();
  const promptMessages: OpenAI.ChatCompletionMessageParam[] = [
    {
      role: "system",
      content: "请根据以下对话内容生成一个简短的标题（不超过20个字）。只返回标题，不要其他内容。",
    },
    { role: "user", content: messages[0].content },
  ];
  if (messages[1]) {
    promptMessages.push({ role: "assistant", content: messages[1].content.slice(0, 200) });
  }

  const promptText = promptMessages
    .map((m) => (typeof m.content === "string" ? m.content : ""))
    .join("\n");
  const start = Date.now();

  try {
    const raw = await provider.createChatCompletion({
      messages: promptMessages,
      maxTokens: 50,
    });
    // Strip markdown formatting plus any wrapping quotes/brackets the model
    // sometimes adds, then clamp length so titles land in the DB as plain text.
    const title = truncateChars(
      stripMarkdown(raw)
        .replace(/^["'「『【\[]+|["'」』】\]]+$/g, "")
        .trim(),
      30
    );

    recordLlmCall({
      provider: provider.name,
      model: provider.chatModel,
      operation: "title",
      latencyMs: Date.now() - start,
      conversationId,
      promptText,
      completionText: title,
      status: "success",
    });

    // A title with no letters/digits (e.g. leftover markdown punctuation such
    // as "*") is noise — fall back so we never store a meaningless title.
    const finalTitle = /[\p{L}\p{N}]/u.test(title) ? title : fallback;
    titleLog.info({ title: finalTitle }, "conversation title generated");
    return finalTitle;
  } catch (err) {
    recordLlmCall({
      provider: provider.name,
      model: provider.chatModel,
      operation: "title",
      latencyMs: Date.now() - start,
      conversationId,
      promptText,
      status: "error",
      error: err instanceof Error ? err.message : String(err),
    });
    titleLog.warn({ err }, "title generation failed, using fallback title");
    return fallback;
  }
}
