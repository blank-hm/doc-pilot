import { createChildLogger } from "./logger.js";

const log = createChildLogger("retry");

export interface RetryOptions {
  /** 最大重试次数（不含首次尝试）。 */
  maxRetries?: number;
  /** 指数退避的基础延迟（毫秒）。 */
  baseDelayMs?: number;
  /** 单次退避延迟的上限（毫秒）。 */
  maxDelayMs?: number;
  /** 判断错误是否可重试的谓词函数。 */
  shouldRetry?: (error: unknown) => boolean;
  /** 重试日志中使用的标签。 */
  context?: string;
}

const DEFAULT_MAX_RETRIES = Number(process.env.LLM_MAX_RETRIES) || 3;
const DEFAULT_BASE_DELAY = Number(process.env.LLM_RETRY_BASE_DELAY_MS) || 500;
const DEFAULT_MAX_DELAY = Number(process.env.LLM_RETRY_MAX_DELAY_MS) || 8000;

const RETRYABLE_CODES = new Set([
  "ECONNRESET",
  "ETIMEDOUT",
  "ECONNREFUSED",
  "EAI_AGAIN",
  "ENOTFOUND",
  "EPIPE",
  "UND_ERR_SOCKET",
  "UND_ERR_CONNECT_TIMEOUT",
]);

function getStatusCode(err: unknown): number | undefined {
  if (typeof err === "object" && err !== null && "status" in err) {
    const s = (err as { status?: unknown }).status;
    if (typeof s === "number") return s;
  }
  return undefined;
}

/**
 * 判断错误是否为值得重试的瞬时错误。
 * 会对限流（429）、服务端错误（5xx）和网络层失败进行重试；
 * 不会重试其他 4xx 客户端错误（鉴权、请求错误、未找到）。
 */
export function isRetryableError(err: unknown): boolean {
  const status = getStatusCode(err);
  if (status !== undefined) {
    return status === 429 || status >= 500;
  }

  if (err instanceof Error) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code && RETRYABLE_CODES.has(code)) return true;
    if (/network|timeout|timed out|socket hang up|fetch failed|ECONNRESET/i.test(err.message)) {
      return true;
    }
  }

  return false;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * 运行一个异步函数，在瞬时失败时自动重试，
 * 采用带抖动的指数退避策略。
 */
export async function withRetry<T>(
  fn: () => Promise<T>,
  options: RetryOptions = {}
): Promise<T> {
  const {
    maxRetries = DEFAULT_MAX_RETRIES,
    baseDelayMs = DEFAULT_BASE_DELAY,
    maxDelayMs = DEFAULT_MAX_DELAY,
    shouldRetry = isRetryableError,
    context = "operation",
  } = options;

  let lastError: unknown;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;

      if (attempt === maxRetries || !shouldRetry(err)) {
        throw err;
      }

      const backoff = Math.min(maxDelayMs, baseDelayMs * 2 ** attempt);
      // 近似完全抖动：在计算出的退避值的 50%~100% 之间等待
      const waitMs = Math.round(backoff * (0.5 + Math.random() * 0.5));

      log.warn(
        {
          context,
          attempt: attempt + 1,
          maxRetries,
          waitMs,
          status: getStatusCode(err),
          message: err instanceof Error ? err.message : String(err),
        },
        "model call failed, retrying"
      );

      await delay(waitMs);
    }
  }

  throw lastError;
}
