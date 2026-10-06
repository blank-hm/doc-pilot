import { Hono } from "hono";
import bcrypt from "bcryptjs";
import { prisma } from "../db/client.js";
import { generateToken, type AuthEnv } from "../middleware/auth.js";
import { createChildLogger } from "../lib/logger.js";

const log = createChildLogger("auth-route");

const auth = new Hono<AuthEnv>();

// ============================================================
// 注册
// ============================================================
auth.post("/register", async (c) => {
  const { email, password, name } = await c.req.json<{
    email: string;
    password: string;
    name: string;
  }>();

  // 参数校验
  if (!email || !password || !name) {
    return c.json({ success: false, error: "邮箱、密码和名称均为必填项" }, 400);
  }
  if (password.length < 6) {
    return c.json({ success: false, error: "密码长度至少为 6 位" }, 400);
  }
  // 简单的邮箱格式校验
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return c.json({ success: false, error: "邮箱格式不正确" }, 400);
  }

  // 检查邮箱是否已注册
  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    return c.json({ success: false, error: "该邮箱已被注册" }, 409);
  }

  // 密码加密
  const passwordHash = await bcrypt.hash(password, 10);

  // 检查是否是第一个用户，如果是则设为管理员
  try {
    const userCount = await prisma.user.count();
    const role = userCount === 0 ? "admin" : "user";

    log.info({ userCount, assignedRole: role }, "creating user with role");

    // 创建用户
    const user = await prisma.user.create({
      data: { email, name, passwordHash, role },
    });

    log.info({ userId: user.id, email, role }, "user registered");

    // 生成 token
    const token = generateToken({ userId: user.id, email: user.email });

    return c.json(
      {
        success: true,
        data: {
          token,
          user: {
            id: user.id,
            email: user.email,
            name: user.name,
            role: user.role,
          },
        },
      },
      201
    );
  } catch (error) {
    log.error({ error, email }, "failed to create user");
    throw error;
  }
});

// ============================================================
// 登录
// ============================================================
auth.post("/login", async (c) => {
  const { email, password } = await c.req.json<{
    email: string;
    password: string;
  }>();

  if (!email || !password) {
    return c.json({ success: false, error: "邮箱和密码均为必填项" }, 400);
  }

  // 查找用户
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user) {
    return c.json({ success: false, error: "邮箱或密码错误" }, 401);
  }

  // 验证密码
  const isValid = await bcrypt.compare(password, user.passwordHash);
  if (!isValid) {
    return c.json({ success: false, error: "邮箱或密码错误" }, 401);
  }

  log.info({ userId: user.id, email }, "user logged in");

  // 生成 token
  const token = generateToken({ userId: user.id, email: user.email });

  return c.json({
    success: true,
    data: {
      token,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
      },
    },
  });
});

// ============================================================
// 获取当前用户信息
// ============================================================
auth.get("/me", async (c) => {
  const userId = c.get("userId");
  if (!userId) {
    return c.json({ success: false, error: "未认证" }, 401);
  }

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, email: true, name: true, role: true, createdAt: true },
  });

  if (!user) {
    return c.json({ success: false, error: "用户不存在" }, 404);
  }

  return c.json({
    success: true,
    data: {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      createdAt: user.createdAt.toISOString(),
    },
  });
});

export default auth;
