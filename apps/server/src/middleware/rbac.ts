import { Context, Next } from "hono";
import { prisma } from "../db/client.js";
import { createChildLogger } from "../lib/logger.js";
import type { AuthEnv } from "./auth.js";

const log = createChildLogger("rbac-middleware");

/** 扩展 AuthEnv 以包含用户角色 */
export type RbacEnv = AuthEnv & {
  Variables: {
    userId: string;
    userEmail: string;
    userRole: string;
  };
};

/**
 * 角色检查中间件工厂。
 * 从已认证的 userId 查询用户角色，检查是否在允许的角色列表中。
 * 未授权时返回 403。
 *
 * @param allowedRoles 允许访问的角色列表，如 ["admin"] 或 ["admin", "user"]
 *
 * @example
 * // 只有管理员可以访问
 * route.delete("/users/:id", requireRole(["admin"]), handler)
 *
 * @example
 * // 管理员和普通用户都可以访问
 * route.get("/dashboard", requireRole(["admin", "user"]), handler)
 */
export function requireRole(allowedRoles: string[]) {
  return async (c: Context<RbacEnv>, next: Next) => {
    const userId = c.get("userId");
    if (!userId) {
      log.warn({ path: c.req.path }, "requireRole: userId not found in context");
      return c.json({ success: false, error: "未认证" }, 401);
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { role: true },
    });

    if (!user) {
      log.warn({ userId, path: c.req.path }, "requireRole: user not found");
      return c.json({ success: false, error: "用户不存在" }, 404);
    }

    if (!allowedRoles.includes(user.role)) {
      log.warn(
        { userId, userRole: user.role, path: c.req.path, allowedRoles },
        "requireRole: permission denied"
      );
      return c.json({ success: false, error: "权限不足，需要管理员权限" }, 403);
    }

    // 将角色注入 context，供后续处理使用
    c.set("userRole", user.role);
    await next();
  };
}

/**
 * 管理员快捷中间件。
 * 等同于 requireRole(["admin"])
 */
export const requireAdmin = requireRole(["admin"]);

/**
 * 已认证用户快捷中间件。
 * 等同于 requireRole(["admin", "user"])
 */
export const requireAuth = requireRole(["admin", "user"]);
