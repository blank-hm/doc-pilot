import { createChildLogger } from "./logger.js";

const log = createChildLogger("retry");

export interface RetryOptions {
  /** Max number of retries (excluding the first attempt). */
  maxRetries?: number;
  /** Base delay in ms for exponential backoff. */
  baseDelayMs?: number;
  /** Upper bound for a single backoff delay in ms. */
  maxDelayMs?: number;
  /** Predicate deciding whether an error is retryable. */
  shouldRetry?: (error: unknown) => boolean;
  /** Label used in retry logs. */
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
 * Decide whether an error is transient and worth retrying.
 * Retries rate-limit (429), server errors (5xx) and network-level failures;
 * does NOT retry other 4xx client errors (auth, bad request, not found).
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
 * Run an async function with automatic retries on transient failures,
 * using exponential backoff with jitter.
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
      // Full-ish jitter: wait between 50%~100% of the computed backoff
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
