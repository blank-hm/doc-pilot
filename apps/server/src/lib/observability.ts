import { createChildLogger } from "./logger.js";

const log = createChildLogger("observability");

/**
 * LLM observability: an in-memory ring buffer of per-call traces capturing
 * latency, token usage and estimated cost, plus aggregate stats.
 *
 * Design notes:
 * - Mirrors the log ring buffer in lib/logger.ts (zero extra infra, low latency).
 *   It is intentionally NOT persisted: a restart clears it. For production you
 *   would flush these traces to a DB / ClickHouse / Loki, or push spans to an
 *   OpenTelemetry collector. The recorder interface stays the same.
 * - Token counts prefer the provider-reported usage; when absent (common for
 *   streaming responses) we fall back to a heuristic estimator.
 * - Cost uses an approximate per-model price table; override via env to match
 *   your actual billing.
 */

export type LlmOperation =
  | "chat"
  | "query-rewrite"
  | "title"
  | "embedding"
  | "rerank";

export interface LlmCallTrace {
  /** Stable monotonically increasing id within the process lifetime. */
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
  /** Truncated prompt text for debugging (max 2000 chars). */
  promptText?: string;
  /** Truncated completion text for debugging (max 1000 chars). */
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
  /** Provider-reported token counts (preferred when available). */
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
  /** Raw text used to estimate tokens when the provider did not report usage. */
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
 * Approximate list prices in USD per 1M tokens. These are rough defaults;
 * update them (or set the global env overrides below) to match real billing.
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
 * Heuristic token estimate: CJK characters count ~1 token each, other text
 * ~1 token per 4 characters. Good enough for cost/usage dashboards when the
 * provider does not return usage (e.g. most streaming responses).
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

/** Estimated cost in USD for a call, rounded to 6 decimals. */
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
    // Resolve token counts: prefer provider usage, else estimate from text.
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

/** Record a single LLM/embedding call. Returns the stored trace. */
export function recordLlmCall(input: LlmCallInput): LlmCallTrace {
  return traceBuffer.record(input);
}

/** Recent traces (oldest → newest), optionally limited to the last N. */
export function getRecentLlmCalls(limit?: number): LlmCallTrace[] {
  return traceBuffer.get(limit);
}

/** Aggregate stats over the retained traces. */
export function getLlmStats(): LlmStats {
  return traceBuffer.stats();
}
