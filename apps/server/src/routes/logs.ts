import { Hono } from "hono";
import { getRecentLogs } from "../lib/logger.js";
import { getRecentLlmCalls, getLlmStats } from "../lib/observability.js";

const logs = new Hono();

// Get recent server logs (in-memory ring buffer)
logs.get("/", (c) => {
  const limitParam = c.req.query("limit");
  const limit = limitParam ? Math.min(Number(limitParam) || 200, 500) : 200;

  return c.json({ success: true, data: getRecentLogs(limit) });
});

// Get recent LLM call traces + aggregate stats (in-memory ring buffer)
logs.get("/llm-calls", (c) => {
  const limitParam = c.req.query("limit");
  const limit = limitParam ? Math.min(Number(limitParam) || 100, 200) : 100;

  return c.json({
    success: true,
    data: { calls: getRecentLlmCalls(limit), stats: getLlmStats() },
  });
});

export default logs;
