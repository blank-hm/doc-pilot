import type { Hono, Env } from "hono";
import { createChildLogger } from "../lib/logger.js";

const log = createChildLogger("error");

/** 允许对外返回的错误状态码集合。 */
type ErrorStatus = 400 | 404 | 409 | 500;

export function setupErrorHandler<E extends Env = {}>(app: Hono<E>) {
  app.onError((err, c) => {
    const reqId = (c.get("reqId" as never) as string) || "unknown";
    const method = c.req.method;
    const path = c.req.path;

    // 将 Prisma 已知请求错误映射为合适的 HTTP 状态码
    const code = (err as { code?: string }).code;
    let status: ErrorStatus = 500;
    let message = "Internal Server Error";
    if (code === "P2025") {
      // 目标记录不存在（删除/更新未命中）
      status = 404;
      message = "Not Found";
    } else if (code === "P2002") {
      // 唯一约束冲突
      status = 409;
      message = "Conflict";
    } else if (code === "P2003") {
      // 外键约束失败
      status = 400;
      message = "Invalid reference";
    }

    if (status >= 500) {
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
    } else {
      // 客户端类错误无需打印堆栈，降级为 warn
      log.warn({ reqId, method, path, code }, "request failed");
    }

    return c.json({ success: false, error: message }, status);
  });

  app.notFound((c) => {
    const method = c.req.method;
    const path = c.req.path;

    log.warn({ method, path }, "route not found");

    return c.json({ success: false, error: "Not Found" }, 404);
  });
}
