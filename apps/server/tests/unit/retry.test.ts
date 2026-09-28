import { describe, it, expect, vi } from "vitest";
import { withRetry, isRetryableError } from "../../src/lib/retry";

const fast = { baseDelayMs: 1, maxDelayMs: 2 };

function statusError(status: number) {
  return Object.assign(new Error(`${status} status code`), { status });
}

describe("isRetryableError", () => {
  it("retries on 5xx and 429", () => {
    expect(isRetryableError(statusError(503))).toBe(true);
    expect(isRetryableError(statusError(500))).toBe(true);
    expect(isRetryableError(statusError(429))).toBe(true);
  });

  it("does not retry on other 4xx client errors", () => {
    expect(isRetryableError(statusError(400))).toBe(false);
    expect(isRetryableError(statusError(401))).toBe(false);
    expect(isRetryableError(statusError(404))).toBe(false);
  });

  it("retries on network-level errors", () => {
    expect(isRetryableError(Object.assign(new Error("x"), { code: "ECONNRESET" }))).toBe(true);
    expect(isRetryableError(new Error("fetch failed"))).toBe(true);
  });
});

describe("withRetry", () => {
  it("returns the result when the first attempt succeeds", async () => {
    const fn = vi.fn().mockResolvedValue("ok");
    await expect(withRetry(fn, fast)).resolves.toBe("ok");
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("retries a transient failure then succeeds", async () => {
    const fn = vi
      .fn()
      .mockRejectedValueOnce(statusError(503))
      .mockRejectedValueOnce(statusError(503))
      .mockResolvedValue("recovered");
    await expect(withRetry(fn, fast)).resolves.toBe("recovered");
    expect(fn).toHaveBeenCalledTimes(3);
  });

  it("does not retry a non-retryable error", async () => {
    const fn = vi.fn().mockRejectedValue(statusError(400));
    await expect(withRetry(fn, fast)).rejects.toThrow();
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("throws after exhausting maxRetries", async () => {
    const fn = vi.fn().mockRejectedValue(statusError(503));
    await expect(withRetry(fn, { ...fast, maxRetries: 2 })).rejects.toThrow();
    // 1 initial attempt + 2 retries
    expect(fn).toHaveBeenCalledTimes(3);
  });
});
