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
 * 利用近期对话历史，把追问改写成一个可独立用于检索的完整问题
 * （多轮指代消解）。
 *
 * 对「那第二点呢?」这类原始追问直接做纯向量/关键词检索会失败，因为它缺乏
 * 上下文，因此我们先对其进行改写。首轮（无历史）会跳过，以避免额外的一次
 * LLM 调用；任何失败都回退到原始问题，因此检索绝不会被阻塞。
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
 * 使用 RAG 以流式返回对话响应。
 * 流程：加载历史 → 改写追问 → 混合检索 →
 * 构建 prompt → 从当前 provider 流式输出，同时记录可观测性数据。
 */
export async function* streamChat(
  conversationId: string,
  userMessage: string
): AsyncGenerator<string, { sources: RetrievalResult[]; tokenUsage: number }, void> {
  const chatLog = log.child({ conversationId });
  chatLog.info("starting chat stream");

  // 1. 获取对话及知识库
  const conversation = await prisma.conversation.findUnique({
    where: { id: conversationId },
    include: { knowledgeBase: true },
  });

  if (!conversation) {
    throw new Error("Conversation not found");
  }

  // 2. 先加载历史（下面也会复用于问题改写）。
  //    错误/失败条目不会纳入 LLM 上下文。
  const history = await prisma.message.findMany({
    where: { conversationId, role: { in: ["user", "assistant"] } },
    orderBy: { createdAt: "asc" },
    take: MAX_HISTORY * 2,
  });

  // 3. 将追问改写成一个可独立用于检索的完整问题
  const retrievalQuery = await condenseQuery(userMessage, history, conversationId);
  if (retrievalQuery !== userMessage) {
    chatLog.info(
      { original: userMessage, rewritten: retrievalQuery },
      "query condensed for retrieval"
    );
  }

  // 4. 使用改写后的问题进行混合检索
  const sources = await retrieveContext(retrievalQuery, conversation.knowledgeBaseId);
  chatLog.info({ sourceCount: sources.length }, "context retrieved");

  // 5. 构建上下文字符串
  const contextStr = sources
    .map((s, i) => `[${i + 1}] 来源: ${s.documentName}\n${s.content}`)
    .join("\n\n");

  // 6. 构建消息（LLM 看到的是原始用户消息，而非改写后的问题）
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

  // 7. 从当前 provider 流式输出响应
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

  // 8. 可观测性：记录本次对话调用（token 用量 + 延迟 + 成本）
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
 * 按 Unicode 码点而非 UTF-16 码元截断，从而保证代理对（如 emoji）
 * 不会在边界处被拆分成孤立的代理项。
 */
function truncateChars(text: string, max: number): string {
  return [...text].slice(0, max).join("");
}

/**
 * 为对话生成标题。
 *
 * 使用首轮用户消息（若有则加上助手回复）请求模型生成一个简短标题。
 * 一旦用户已经发言，就绝不回退到「新对话」占位文案：若尚无消息，或模型
 * 调用失败/返回空，则从首条消息内容派生标题，确保每个对话都有有意义的标题。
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

  // 兜底标题取自首条可用内容，确保用户已发言后不会再显示「新对话」占位文案。
  const fallback = messages.length
    ? truncateChars(stripMarkdown(messages[0].content), 20) || "新对话"
    : "新对话";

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
    // 剥离 markdown 格式以及模型有时会添加的包裹引号/括号，
    // 再限制长度，使标题以纯文本形式落库。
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

    // 不含任何字母/数字的标题（如残留的 markdown 标点 "*"）属于噪声 ——
    // 回退处理，确保绝不存储无意义的标题。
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
