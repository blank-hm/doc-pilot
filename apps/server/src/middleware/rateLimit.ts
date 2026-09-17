import { Context, Next } from "hono";

const rateLimitMap = new Map<string, { count: number; resetAt: number }>();

/**
 * Simple in-memory rate limiting middleware.
 * For production, use Redis-based rate limiting.
 */
export async function rateLimitMiddleware(
  maxRequests: number = 60,
  windowMs: number = 60_000
) {
  return async (c: Context, next: Next) => {
    const key = c.req.header("x-forwarded-for") || "unknown";
    const now = Date.now();

    let entry = rateLimitMap.get(key);

    if (!entry || now > entry.resetAt) {
      entry = { count: 0, resetAt: now + windowMs };
      rateLimitMap.set(key, entry);
    }

    entry.count++;

    if (entry.count > maxRequests) {
      return c.json(
        { success: false, error: "Too many requests" },
        429
      );
    }

    c.header("X-RateLimit-Remaining", String(maxRequests - entry.count));
    await next();
  };
}
