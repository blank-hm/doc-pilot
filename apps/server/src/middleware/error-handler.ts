import type { Hono } from "hono";
import { createChildLogger } from "../lib/logger.js";

const log = createChildLogger("error");

export function setupErrorHandler(app: Hono) {
  app.onError((err, c) => {
    const reqId = (c.get("reqId" as never) as string) || "unknown";
    const method = c.req.method;
    const path = c.req.path;

    log.error(
      {
        reqId,
        method,
        path,
        err: {
          message: err.message,
          stack: err.stack,
          name: err.name,
        },
      },
      "unhandled exception"
    );

    return c.json(
      { success: false, error: "Internal Server Error" },
      500
    );
  });

  app.notFound((c) => {
    const method = c.req.method;
    const path = c.req.path;

    log.warn({ method, path }, "route not found");

    return c.json({ success: false, error: "Not Found" }, 404);
  });
}
