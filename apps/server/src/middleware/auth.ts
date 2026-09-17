import { Context, Next } from "hono";

/**
 * Simple API key authentication middleware.
 * Configure your auth strategy based on project requirements.
 */
export async function authMiddleware(c: Context, next: Next) {
  // For development, skip authentication
  if (process.env.NODE_ENV === "development") {
    await next();
    return;
  }

  const apiKey = c.req.header("Authorization");

  if (!apiKey) {
    return c.json({ success: false, error: "Unauthorized" }, 401);
  }

  // Add your authentication logic here
  await next();
}
