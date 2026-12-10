import OpenAI from "openai";
import { prisma } from "../db/client.js";
import { providerManager } from "../providers/providerManager.js";
import { getToolDefinitions, executeTool } from "./tools.js";
import { recordLlmCall } from "../lib/observability.js";
import { createChildLogger } from "../lib/logger.js";

const log = createChildLogger("agent-service");

/** Agent 系统提示词 */
const AGENT_SYSTEM_PROMPT = `你是一个智能助手，可以使用工具来帮助用户完成任务。

你有以下工具可用：
1. **知识库搜索** - 在用户的知识库中搜索信息
2. **列出知识库** - 查看用户有哪些知识库
3. **计算器** - 执行数学计算
4. **获取时间** - 获取当前日期时间

工作流程：
1. 分析用户的需求，判断是否需要使用工具
2. 如果需要查询知识库，先调用 list_knowledge_bases 获取知识库列表
3. 然后使用 search_knowledge_base 在相关知识库中搜索
4. 根据工具返回的结果，给出完整、准确的回答

注意事项：
- 如果不需要工具就能回答（如闲聊、简单问题），直接回答即可
- 使用工具时，先说明你要做什么，然后调用工具
- 根据工具返回的结果组织最终回答，引用来源
- 如果工具返回的信息不足以回答，如实告知用户`;

/** 单次工具调用的结果（用于 SSE 推送给前端） */
export interface ToolCallResult {
  toolName: string;
  args: Record<string, unknown>;
  result: string;
  duration: number;
}

/** Agent 流式响应的 yield 类型 */
export type AgentStreamEvent =
  | { type: "thinking"; content: string }
  | { type: "tool_call"; toolCall: ToolCallResult }
  | { type: "token"; content: string }
  | { type: "done"; messageId: string };

/**
 * Agent 对话流 —— 实现 ReAct 循环。
 *
 * 核心流程：
 * 1. 用户消息 + 历史 + 工具定义 → 发送给 LLM
 * 2. LLM 返回 tool_calls → 执行工具 → 将结果追加到消息历史
 * 3. 再次发送给 LLM（可能继续调用工具或直接回答）
 * 4. 重复直到 LLM 给出最终文本回复
 * 5. 流式输出最终回复
 *
 * 最大工具调用轮次限制为 5，防止无限循环。
 */
export async function* streamAgentChat(
  conversationId: string,
  userMessage: string,
  userId: string
): AsyncGenerator<AgentStreamEvent, void, void> {
  const agentLog = log.child({ conversationId });
  agentLog.info("starting agent chat stream");

  // 1. 加载对话历史
  const history = await prisma.agentMessage.findMany({
    where: { conversationId },
    orderBy: { createdAt: "asc" },
    take: 20, // 最近 20 条消息
  });

  // 构建 OpenAI 消息格式的历史
  const messages: OpenAI.ChatCompletionMessageParam[] = [
    { role: "system", content: AGENT_SYSTEM_PROMPT },
    ...history.map((msg) => {
      if (msg.role === "tool") {
        return {
          role: "tool" as const,
          content: msg.content,
          tool_call_id: msg.toolCallId || "",
        };
      }
      if (msg.role === "assistant" && msg.toolCalls) {
        return {
          role: "assistant" as const,
          content: msg.content || null,
          tool_calls: msg.toolCalls as unknown as OpenAI.ChatCompletionMessageToolCall[],
        };
      }
      return {
        role: msg.role as "user" | "assistant",
        content: msg.content,
      };
    }),
    { role: "user", content: userMessage },
  ];

  const provider = providerManager.getProvider();
  const tools = getToolDefinitions();
  const maxRounds = 5; // 最大工具调用轮次
  let round = 0;
  let finalContent = "";

  // 2. ReAct 循环
  while (round < maxRounds) {
    round++;
    agentLog.info({ round }, "agent loop iteration");

    const start = Date.now();
    const response = await provider.getClient().chat.completions.create({
      model: provider.chatModel,
      messages,
      tools,
      tool_choice: "auto",
      stream: false, // 工具调用阶段不使用流式，最终回答才用流式
    });

    const choice = response.choices[0];
    if (!choice) {
      throw new Error("No response from LLM");
    }

    const assistantMessage = choice.message;

    // 记录本次 LLM 调用
    recordLlmCall({
      provider: provider.name,
      model: provider.chatModel,
      operation: "agent-loop",
      latencyMs: Date.now() - start,
      conversationId,
      totalTokens: response.usage?.total_tokens,
      status: "success",
      meta: { round, hasToolCalls: !!assistantMessage.tool_calls?.length },
    });

    // 情况 A: LLM 请求调用工具
    if (assistantMessage.tool_calls && assistantMessage.tool_calls.length > 0) {
      // 将 assistant 的带 tool_calls 消息加入历史
      messages.push({
        role: "assistant",
        content: assistantMessage.content || null,
        tool_calls: assistantMessage.tool_calls,
      });

      // 持久化 assistant 消息（含 tool_calls）
      await prisma.agentMessage.create({
        data: {
          conversationId,
          role: "assistant",
          content: assistantMessage.content || "",
          toolCalls: assistantMessage.tool_calls as any,
        },
      });

      // 如果有文本内容，先推送给前端
      if (assistantMessage.content) {
        yield { type: "thinking", content: assistantMessage.content };
      }

      // 执行每个工具调用
      for (const toolCall of assistantMessage.tool_calls) {
        const toolName = toolCall.function.name;
        let args: Record<string, unknown> = {};
        try {
          args = JSON.parse(toolCall.function.arguments || "{}");
        } catch {
          args = {};
        }

        agentLog.info({ toolName, args }, "executing tool call");

        const toolStart = Date.now();
        const result = await executeTool(toolName, args, userId);
        const toolDuration = Date.now() - toolStart;

        agentLog.info({ toolName, duration: toolDuration }, "tool call completed");

        // 推送工具调用结果给前端
        yield {
          type: "tool_call",
          toolCall: { toolName, args, result, duration: toolDuration },
        };

        // 将工具结果追加到消息历史
        messages.push({
          role: "tool",
          content: result,
          tool_call_id: toolCall.id,
        });

        // 持久化工具结果消息
        await prisma.agentMessage.create({
          data: {
            conversationId,
            role: "tool",
            content: result,
            toolCallId: toolCall.id,
          },
        });
      }

      // 继续下一轮循环，让 LLM 根据工具结果继续推理
      continue;
    }

    // 情况 B: LLM 给出最终文本回复（无工具调用）
    // 使用流式输出最终回复
    const finalStart = Date.now();
    const stream = await provider.streamChat(messages);

    let tokenCount = 0;
    for await (const chunk of stream) {
      const content = chunk.choices[0]?.delta?.content || "";
      if (content) {
        finalContent += content;
        yield { type: "token", content };
      }
      if (chunk.usage) {
        tokenCount = chunk.usage.total_tokens;
      }
    }

    recordLlmCall({
      provider: provider.name,
      model: provider.chatModel,
      operation: "agent-final",
      latencyMs: Date.now() - finalStart,
      conversationId,
      totalTokens: tokenCount,
      status: "success",
    });

    // 持久化最终回复
    const savedMsg = await prisma.agentMessage.create({
      data: {
        conversationId,
        role: "assistant",
        content: finalContent,
      },
    });

    // 更新对话标题（首轮时）
    const msgCount = await prisma.agentMessage.count({
      where: { conversationId, role: { in: ["user", "assistant"] } },
    });
    if (msgCount <= 3) {
      const title = userMessage.slice(0, 30) || "Agent 对话";
      await prisma.agentConversation.update({
        where: { id: conversationId },
        data: { title },
      });
    }

    yield { type: "done", messageId: savedMsg.id };
    agentLog.info({ rounds: round, contentLength: finalContent.length }, "agent chat complete");
    return;
  }

  // 达到最大轮次，强制生成最终回复
  messages.push({
    role: "user",
    content: "[系统提示] 已达到最大工具调用次数，请直接根据已有信息给出最终回答。",
  });

  const stream = await provider.streamChat(messages);
  for await (const chunk of stream) {
    const content = chunk.choices[0]?.delta?.content || "";
    if (content) {
      finalContent += content;
      yield { type: "token", content };
    }
  }

  const savedMsg = await prisma.agentMessage.create({
    data: {
      conversationId,
      role: "assistant",
      content: finalContent,
    },
  });

  yield { type: "done", messageId: savedMsg.id };
  agentLog.warn({ maxRounds }, "agent reached max rounds, forced final response");
}
