import { Hono } from "hono";
import { prisma } from "../db/client.js";
import { authMiddleware } from "../middleware/auth.js";
import { requireAdmin, type RbacEnv } from "../middleware/rbac.js";
import { createChildLogger } from "../lib/logger.js";

const log = createChildLogger("admin-route");

const admin = new Hono<RbacEnv>();

// 所有管理员路由都需要认证 + 管理员权限
admin.use("/*", authMiddleware, requireAdmin);

// ============================================================
// 获取所有用户列表（仅管理员）
// ============================================================
admin.get("/users", async (c) => {
  const users = await prisma.user.findMany({
    select: {
      id: true,
      email: true,
      name: true,
      role: true,
      createdAt: true,
      _count: {
        select: {
          knowledgeBases: true,
          conversations: true,
        },
      },
    },
    orderBy: { createdAt: "desc" },
  });

  return c.json({
    success: true,
    data: users.map((u) => ({
      id: u.id,
      email: u.email,
      name: u.name,
      role: u.role,
      createdAt: u.createdAt.toISOString(),
      stats: {
        knowledgeBases: u._count.knowledgeBases,
        conversations: u._count.conversations,
      },
    })),
  });
});

// ============================================================
// 修改用户角色（仅管理员）
// ============================================================
admin.patch("/users/:userId/role", async (c) => {
  const targetUserId = c.req.param("userId");
  const { role } = await c.req.json<{ role: string }>();

  // 校验角色值
  if (!["admin", "user"].includes(role)) {
    return c.json({ success: false, error: "无效的角色值" }, 400);
  }

  // 不能修改自己的角色（防止误操作）
  const currentUserId = c.get("userId");
  if (currentUserId === targetUserId) {
    return c.json({ success: false, error: "不能修改自己的角色" }, 400);
  }

  // 检查目标用户是否存在
  const targetUser = await prisma.user.findUnique({
    where: { id: targetUserId },
  });

  if (!targetUser) {
    return c.json({ success: false, error: "用户不存在" }, 404);
  }

  // 更新角色
  const updated = await prisma.user.update({
    where: { id: targetUserId },
    data: { role },
    select: { id: true, email: true, name: true, role: true },
  });

  log.info(
    { operatorId: currentUserId, targetUserId, oldRole: targetUser.role, newRole: role },
    "user role updated"
  );

  return c.json({
    success: true,
    data: updated,
  });
});

// ============================================================
// 删除用户（仅管理员）
// ============================================================
admin.delete("/users/:userId", async (c) => {
  const targetUserId = c.req.param("userId");
  const currentUserId = c.get("userId");

  // 不能删除自己
  if (currentUserId === targetUserId) {
    return c.json({ success: false, error: "不能删除自己" }, 400);
  }

  // 检查目标用户是否存在
  const targetUser = await prisma.user.findUnique({
    where: { id: targetUserId },
  });

  if (!targetUser) {
    return c.json({ success: false, error: "用户不存在" }, 404);
  }

  // 删除用户（级联删除相关数据）
  await prisma.user.delete({
    where: { id: targetUserId },
  });

  log.info(
    { operatorId: currentUserId, targetUserId, targetEmail: targetUser.email },
    "user deleted by admin"
  );

  return c.json({
    success: true,
    message: "用户已删除",
  });
});

// ============================================================
// 获取系统统计信息（仅管理员）
// ============================================================
admin.get("/stats", async (c) => {
  const [userCount, knowledgeBaseCount, documentCount, conversationCount] = await Promise.all([
    prisma.user.count(),
    prisma.knowledgeBase.count(),
    prisma.document.count(),
    prisma.conversation.count(),
  ]);

  return c.json({
    success: true,
    data: {
      users: userCount,
      knowledgeBases: knowledgeBaseCount,
      documents: documentCount,
      conversations: conversationCount,
    },
  });
});

export default admin;
