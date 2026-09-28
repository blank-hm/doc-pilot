import { createMiddleware } from "hono/factory";
import { randomUUID } from "node:crypto";
import { createChildLogger } from "../lib/logger.js";

const log = createChildLogger("http");

export const requestLogger = createMiddleware(async (c, next) => {
  const reqId = c.req.header("x-request-id") || randomUUID();
  const start = Date.now();

  c.set("reqId" as never, reqId as never);
  c.header("x-request-id", reqId);

  const method = c.req.method;
  const path = c.req.path;

  // Skip logging for log/observability polling requests to avoid noise
  if (path === "/api/logs" || path.startsWith("/api/logs/")) {
    await next();
    return;
  }

  const query = c.req.query();
  const reqLog = log.child({ reqId, method, path });

  if (method === "GET" || method === "DELETE") {
    reqLog.info({ query }, "incoming request");
  } else {
    try {
      const body = await c.req.json();
      reqLog.info({ body }, "incoming request");
      c.set("requestBody" as never, body as never);
    } catch {
      try {
        const formData = await c.req.parseBody();
        const sanitized = Object.fromEntries(
          Object.entries(formData).map(([k, v]) => [
            k,
            v instanceof File ? `[File: ${v.name}, ${v.size}b]` : v,
          ])
        );
        reqLog.info({ body: sanitized }, "incoming request");
      } catch {
        reqLog.info("incoming request");
      }
    }
  }

  await next();

  const duration = Date.now() - start;
  reqLog.info(
    { statusCode: c.res.status, duration: `${duration}ms` },
    "request completed"
  );
});
