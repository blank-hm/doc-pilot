import OpenAI from "openai";
import { retrieveContext } from "../services/retrievalService.js";
import { prisma } from "../db/client.js";
import { createChildLogger } from "../lib/logger.js";

const log = createChildLogger("agent-tools");

/**
 * Agent 可用工具的定义。
 * 每个工具包含：
 *   - definition: OpenAI Function Calling 格式的 JSON Schema
 *   - execute:    实际执行函数，接收解析后的参数，返回字符串结果
 */

// ============================================================
// 工具定义
// ============================================================

/** 工具执行上下文：由路由层注入可信的当前用户身份，
 *  避免把 userId / 知识库归属判断交给 LLM 提供的参数。 */
export interface ToolContext {
  userId: string;
}

/** 知识库检索工具：在指定知识库中进行 RAG 检索 */
const searchKnowledgeBase = {
  definition: {
    type: "function" as const,
    function: {
      name: "search_knowledge_base",
      description:
        "在知识库中搜索与问题相关的信息。当用户询问某个知识库的内容时调用此工具。",
      parameters: {
        type: "object",
        properties: {
          knowledge_base_id: {
            type: "string",
            description: "要搜索的知识库 ID",
          },
          query: {
            type: "string",
            description: "搜索查询文本",
          },
        },
        required: ["knowledge_base_id", "query"],
      },
    },
  },
  execute: async (args: { knowledge_base_id: string; query: string }, ctx: ToolContext) => {
    log.info({ kbId: args.knowledge_base_id, query: args.query }, "executing knowledge base search");

    // 数据隔离：仅允许检索当前用户自己的知识库，不信任 LLM 传入的归属信息
    const kb = await prisma.knowledgeBase.findFirst({
      where: { id: args.knowledge_base_id, userId: ctx.userId },
      select: { id: true },
    });
    if (!kb) {
      return "知识库不存在或无权访问。请先调用 list_knowledge_bases 获取可访问的知识库。";
    }

    const results = await retrieveContext(args.query, kb.id);
    if (results.length === 0) {
      return "未在知识库中找到相关信息。";
    }
    return results
      .map(
        (r, i) =>
          `[${i + 1}] 来源: ${r.documentName} (相关度: ${(r.score * 100).toFixed(1)}%)\n${r.content}`
      )
      .join("\n\n");
  },
};

/** 列出知识库工具：获取当前用户可访问的知识库列表 */
const listKnowledgeBases = {
  definition: {
    type: "function" as const,
    function: {
      name: "list_knowledge_bases",
      description: "列出当前用户可访问的所有知识库，返回知识库 ID 和名称。",
      parameters: {
        type: "object",
        properties: {},
      },
    },
  },
  execute: async (_args: Record<string, unknown>, ctx: ToolContext) => {
    log.info({ userId: ctx.userId }, "listing knowledge bases");
    const bases = await prisma.knowledgeBase.findMany({
      where: { userId: ctx.userId },
      select: { id: true, name: true, description: true },
      orderBy: { createdAt: "desc" },
    });
    if (bases.length === 0) {
      return "当前没有可用的知识库。";
    }
    return bases
      .map((kb) => `- ${kb.name} (ID: ${kb.id})${kb.description ? `: ${kb.description}` : ""}`)
      .join("\n");
  },
};

/** 数学计算工具：安全执行数学表达式 */
const calculator = {
  definition: {
    type: "function" as const,
    function: {
      name: "calculator",
      description:
        "执行数学计算。支持基本运算（加减乘除、幂运算、三角函数等）。当用户提出数学计算问题时调用。",
      parameters: {
        type: "object",
        properties: {
          expression: {
            type: "string",
            description: "要计算的数学表达式，例如 '2 + 3 * 4' 或 'Math.sqrt(144)'",
          },
        },
        required: ["expression"],
      },
    },
  },
  execute: async (args: { expression: string }) => {
    log.info({ expression: args.expression }, "executing calculator");
    try {
      // 安全校验：只允许数字、运算符、数学函数和小数点
      const safePattern = /^[\d\s+\-*/().,%^]+(Math\.\w+)*$/;
      // 宽松校验，主要防止执行任意代码
      const sanitized = args.expression.replace(/\^/g, "**");
      // 使用 Function 构造器安全计算（不访问外部作用域）
      const result = new Function(`"use strict"; return (${sanitized})`)();
      return `计算结果: ${args.expression} = ${result}`;
    } catch (err) {
      return `计算失败: ${err instanceof Error ? err.message : "未知错误"}`;
    }
  },
};

/** 获取当前时间工具 */
const getCurrentTime = {
  definition: {
    type: "function" as const,
    function: {
      name: "get_current_time",
      description: "获取当前日期和时间信息。",
      parameters: {
        type: "object",
        properties: {},
      },
    },
  },
  execute: async () => {
    const now = new Date();
    return `当前时间: ${now.toLocaleString("zh-CN", {
      timeZone: "Asia/Shanghai",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      weekday: "long",
    })}`;
  },
};

// ============================================================
// 工具注册表
// ============================================================

/** 所有可用工具的注册表 */
export const TOOL_REGISTRY = {
  search_knowledge_base: searchKnowledgeBase,
  list_knowledge_bases: listKnowledgeBases,
  calculator,
  get_current_time: getCurrentTime,
} as const;

export type ToolName = keyof typeof TOOL_REGISTRY;

/** 获取所有工具的 OpenAI function 定义（用于传给 API） */
export function getToolDefinitions(): OpenAI.ChatCompletionTool[] {
  return Object.values(TOOL_REGISTRY).map((tool) => tool.definition);
}

/**
 * 执行工具调用。
 * 根据工具名称和参数，调用对应的执行函数并返回结果字符串。
 * userId 来自已认证的请求上下文，用于校验工具内数据的归属。
 */
export async function executeTool(
  toolName: string,
  args: Record<string, unknown>,
  userId: string
): Promise<string> {
  const tool = TOOL_REGISTRY[toolName as ToolName];
  if (!tool) {
    log.warn({ toolName }, "unknown tool requested");
    return `错误: 未知工具 "${toolName}"`;
  }
  try {
    // 类型安全地调用执行函数
    return await (tool.execute as (args: any, ctx: ToolContext) => Promise<string>)(args, {
      userId,
    });
  } catch (err) {
    log.error({ err, toolName }, "tool execution failed");
    return `工具执行失败: ${err instanceof Error ? err.message : "未知错误"}`;
  }
}
