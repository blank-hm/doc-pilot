import { createChildLogger } from "./logger.js";

const log = createChildLogger("observability");

/**
 * LLM 可观测性：以内存环形缓冲区保存每次调用的 trace，记录延迟、
 * token 用量与预估成本，并提供聚合统计。
 *
 * 设计说明：
 * - 与 lib/logger.ts 中的日志环形缓冲区思路一致（零额外基础设施、低延迟）。
 *   它有意不做持久化：进程重启即清空。生产环境中你可以将这些 trace 落库到
 *   DB / ClickHouse / Loki，或将 span 推送到 OpenTelemetry collector，
 *   recorder 接口保持不变。
 * - token 计数优先采用 provider 上报的用量；缺失时（流式响应常见）回退到
 *   启发式估算。
 * - 成本使用近似的按模型价格表；可通过环境变量覆盖以匹配实际计费。
 */

export type LlmOperation =
  | "chat"
  | "query-rewrite"
  | "title"
  | "embedding"
  | "rerank"
  | "judge"
  | "agent-loop"
  | "agent-final";

export interface LlmCallTrace {
  /** 在进程生命周期内稳定单调递增的 id。 */
  id: number;
  ts: string;
  provider: string;
  model: string;
  operation: LlmOperation;
  latencyMs: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  estimatedCostUsd: number;
  status: "success" | "error";
  conversationId?: string;
  error?: string;
  meta?: Record<string, unknown>;
  /** 用于调试的截断 prompt 文本（最多 2000 字符）。 */
  promptText?: string;
  /** 用于调试的截断 completion 文本（最多 1000 字符）。 */
  completionText?: string;
}

export interface LlmCallInput {
  provider: string;
  model: string;
  operation: LlmOperation;
  latencyMs: number;
  status?: "success" | "error";
  conversationId?: string;
  error?: string;
  meta?: Record<string, unknown>;
  /** provider 上报的 token 计数（可用时优先采用）。 */
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
  /** 当 provider 未上报用量时，用于估算 token 的原始文本。 */
  promptText?: string;
  completionText?: string;
}

export interface LlmStats {
  totalCalls: number;
  successCalls: number;
  errorCalls: number;
  totalTokens: number;
  totalCostUsd: number;
  avgLatencyMs: number;
}

const MAX_TRACES = 200;

/**
 * 每 100 万 token 的近似标价（美元）。这些只是粗略默认值；
 * 请更新它们（或设置下方的全局环境变量覆盖）以匹配真实计费。
 */
const PRICING_PER_M: Record<string, { input: number; output: number }> = {
  "gemini-flash-latest": { input: 0.075, output: 0.3 },
  "gemini-embedding-001": { input: 0.025, output: 0 },
  "deepseek-chat": { input: 0.27, output: 1.1 },
  "text-embedding-v3": { input: 0.07, output: 0 },
};
const DEFAULT_PRICING = { input: 0.5, output: 1.5 };

const ENV_INPUT_PER_M = Number(process.env.LLM_COST_INPUT_PER_M) || 0;
const ENV_OUTPUT_PER_M = Number(process.env.LLM_COST_OUTPUT_PER_M) || 0;

/**
 * 启发式 token 估算：中日韩字符每个约计 1 token，其他文本约每 4 个字符
 * 计 1 token。当 provider 不返回用量时（如大多数流式响应），足以用于
 * 成本/用量看板。
 */
export function estimateTokens(text: string): number {
  if (!text) return 0;
  let cjk = 0;
  let other = 0;
  for (const ch of text) {
    if (/[\u4e00-\u9fa5]/.test(ch)) cjk++;
    else other++;
  }
  return Math.ceil(cjk + other / 4);
}

/** 单次调用的预估成本（美元），保留 6 位小数。 */
export function estimateCost(
  model: string,
  promptTokens: number,
  completionTokens: number
): number {
  const table = PRICING_PER_M[model] ?? DEFAULT_PRICING;
  const input = ENV_INPUT_PER_M || table.input;
  const output = ENV_OUTPUT_PER_M || table.output;
  const cost = (promptTokens / 1e6) * input + (completionTokens / 1e6) * output;
  return Math.round(cost * 1e6) / 1e6;
}

function round6(n: number): number {
  return Math.round(n * 1e6) / 1e6;
}

class TraceBuffer {
  private buf: LlmCallTrace[] = [];
  private seq = 0;

  record(input: LlmCallInput): LlmCallTrace {
    // 解析 token 计数：优先用 provider 上报的用量，否则根据文本估算。
    let promptTokens: number;
    let completionTokens: number;
    let totalTokens: number;

    if (input.totalTokens != null && input.totalTokens > 0) {
      totalTokens = input.totalTokens;
      completionTokens =
        input.completionTokens ?? estimateTokens(input.completionText ?? "");
      promptTokens =
        input.promptTokens ?? Math.max(0, totalTokens - completionTokens);
    } else {
      promptTokens = input.promptTokens ?? estimateTokens(input.promptText ?? "");
      completionTokens =
        input.completionTokens ?? estimateTokens(input.completionText ?? "");
      totalTokens = promptTokens + completionTokens;
    }

    const trace: LlmCallTrace = {
      id: this.seq++,
      ts: new Date().toISOString(),
      provider: input.provider,
      model: input.model,
      operation: input.operation,
      latencyMs: Math.max(0, Math.round(input.latencyMs)),
      promptTokens,
      completionTokens,
      totalTokens,
      estimatedCostUsd: estimateCost(input.model, promptTokens, completionTokens),
      status: input.status ?? "success",
      ...(input.conversationId ? { conversationId: input.conversationId } : {}),
      ...(input.error ? { error: input.error } : {}),
      ...(input.meta ? { meta: input.meta } : {}),
      ...(input.promptText ? { promptText: input.promptText.slice(0, 2000) } : {}),
      ...(input.completionText ? { completionText: input.completionText.slice(0, 1000) } : {}),
    };

    this.buf.push(trace);
    if (this.buf.length > MAX_TRACES) this.buf.shift();

    log.debug(
      {
        operation: trace.operation,
        provider: trace.provider,
        model: trace.model,
        latencyMs: trace.latencyMs,
        totalTokens: trace.totalTokens,
        estimatedCostUsd: trace.estimatedCostUsd,
        status: trace.status,
      },
      "llm call recorded"
    );

    return trace;
  }

  get(limit?: number): LlmCallTrace[] {
    return limit && limit > 0 ? this.buf.slice(-limit) : [...this.buf];
  }

  stats(): LlmStats {
    let totalTokens = 0;
    let totalCostUsd = 0;
    let latencySum = 0;
    let errorCalls = 0;
    for (const t of this.buf) {
      totalTokens += t.totalTokens;
      totalCostUsd += t.estimatedCostUsd;
      latencySum += t.latencyMs;
      if (t.status === "error") errorCalls++;
    }
    const totalCalls = this.buf.length;
    return {
      totalCalls,
      successCalls: totalCalls - errorCalls,
      errorCalls,
      totalTokens,
      totalCostUsd: round6(totalCostUsd),
      avgLatencyMs: totalCalls ? Math.round(latencySum / totalCalls) : 0,
    };
  }
}

const traceBuffer = new TraceBuffer();

/** 记录单次 LLM/embedding 调用，返回已存储的 trace。 */
export function recordLlmCall(input: LlmCallInput): LlmCallTrace {
  return traceBuffer.record(input);
}

/** 近期 trace（从旧到新），可选限制为最近 N 条。 */
export function getRecentLlmCalls(limit?: number): LlmCallTrace[] {
  return traceBuffer.get(limit);
}

/** 对保留的 trace 进行聚合统计。 */
export function getLlmStats(): LlmStats {
  return traceBuffer.stats();
}
