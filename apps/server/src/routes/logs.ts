import { Hono } from "hono";
import { getRecentLogs } from "../lib/logger.js";

const logs = new Hono();

// Get recent server logs (in-memory ring buffer)
logs.get("/", (c) => {
  const limitParam = c.req.query("limit");
  const limit = limitParam ? Math.min(Number(limitParam) || 200, 500) : 200;

  return c.json({ success: true, data: getRecentLogs(limit) });
});

export default logs;
