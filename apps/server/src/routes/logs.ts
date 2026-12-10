import { Hono } from "hono";
import { getRecentLogs } from "../lib/logger.js";
import { getRecentLlmCalls, getLlmStats } from "../lib/observability.js";
import { requireAdmin, type RbacEnv } from "../middleware/rbac.js";

const logs = new Hono<RbacEnv>();

// 日志与 LLM 调用 trace 包含全局（含其他用户）的请求与提示词，
// 属于非用户本人的数据，仅管理员可查看。
logs.use("/*", requireAdmin);

// 获取近期服务端日志（内存环形缓冲区）
logs.get("/", (c) => {
  const limitParam = c.req.query("limit");
  const limit = limitParam ? Math.min(Number(limitParam) || 200, 500) : 200;

  return c.json({ success: true, data: getRecentLogs(limit) });
});

// 获取近期 LLM 调用 trace 及聚合统计（内存环形缓冲区）
logs.get("/llm-calls", (c) => {
  const limitParam = c.req.query("limit");
  const limit = limitParam ? Math.min(Number(limitParam) || 100, 200) : 100;

  return c.json({
    success: true,
    data: { calls: getRecentLlmCalls(limit), stats: getLlmStats() },
  });
});

export default logs;
