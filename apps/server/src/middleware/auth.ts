import { Context, Next } from "hono";
import jwt from "jsonwebtoken";
import { createChildLogger } from "../lib/logger.js";

const log = createChildLogger("auth-middleware");

/** JWT 签名密钥（生产环境应使用环境变量） */
const JWT_SECRET = process.env.JWT_SECRET || "doc-pilot-dev-secret-key-change-in-production";

/** JWT 过期时间 */
const JWT_EXPIRES_IN = "7d";

/** 扩展 Hono Context 的变量类型 */
export type AuthEnv = {
  Variables: {
    userId: string;
    userEmail: string;
  };
};

/** 生成 JWT token */
export function generateToken(payload: { userId: string; email: string }): string {
  return jwt.sign(payload, JWT_SECRET, { expiresIn: JWT_EXPIRES_IN });
}

/** 验证 JWT token 并返回 payload */
export function verifyToken(token: string): { userId: string; email: string } {
  return jwt.verify(token, JWT_SECRET) as { userId: string; email: string };
}

/**
 * JWT 认证中间件。
 * 从 Authorization header 中提取 Bearer token，验证后将 userId/email 注入 context。
 * 未认证或 token 无效时返回 401。
 */
export async function authMiddleware(c: Context<AuthEnv>, next: Next) {
  const authHeader = c.req.header("Authorization");

  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    log.warn({ path: c.req.path }, "missing or invalid authorization header");
    return c.json({ success: false, error: "未提供认证令牌" }, 401);
  }

  const token = authHeader.slice(7); // 去掉 "Bearer " 前缀

  try {
    const payload = verifyToken(token);
    c.set("userId", payload.userId);
    c.set("userEmail", payload.email);
    await next();
  } catch (err) {
    log.warn({ path: c.req.path, error: err instanceof Error ? err.message : String(err) }, "invalid token");
    return c.json({ success: false, error: "认证令牌无效或已过期" }, 401);
  }
}

/**
 * 可选认证中间件。
 * 尝试解析 token，但不强制要求。若 token 有效则注入 userId，否则继续。
 * 适用于无需登录但登录后可增强行为的公开接口。
 */
export async function optionalAuthMiddleware(c: Context<AuthEnv>, next: Next) {
  const authHeader = c.req.header("Authorization");

  if (authHeader && authHeader.startsWith("Bearer ")) {
    const token = authHeader.slice(7);
    try {
      const payload = verifyToken(token);
      c.set("userId", payload.userId);
      c.set("userEmail", payload.email);
    } catch {
      // token 无效时忽略，继续处理
    }
  }

  await next();
}
