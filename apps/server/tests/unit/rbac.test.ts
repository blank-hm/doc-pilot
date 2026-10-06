import { describe, it, expect, vi, beforeEach } from "vitest";
import { requireRole } from "../../src/middleware/rbac.js";
import type { Context, Next } from "hono";

// Mock prisma
vi.mock("../../src/db/client.js", () => ({
  prisma: {
    user: {
      findUnique: vi.fn(),
    },
  },
}));

// Mock logger
vi.mock("../../src/lib/logger.js", () => ({
  createChildLogger: () => ({
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  }),
}));

import { prisma } from "../../src/db/client.js";

describe("RBAC Middleware", () => {
  const mockNext: Next = vi.fn();
  const mockPrismaFindUnique = vi.mocked(prisma.user.findUnique);

  beforeEach(() => {
    vi.clearAllMocks();
  });

  function createMockContext(overrides: {
    userId?: string;
    userEmail?: string;
    path?: string;
  }): Context {
    const variables: Record<string, string> = {};
    if (overrides.userId) variables.userId = overrides.userId;
    if (overrides.userEmail) variables.userEmail = overrides.userEmail;
    
    return {
      get: vi.fn((key: string) => variables[key]),
      set: vi.fn((key: string, value: string) => {
        variables[key] = value;
      }),
      req: {
        path: overrides.path || "/test",
      },
      json: vi.fn((data: any, status?: number) => ({
        data,
        status,
      })),
    } as unknown as Context;
  }

  describe("requireRole", () => {
    it("should return 401 if userId is not in context", async () => {
      const middleware = requireRole(["admin"]);
      const c = createMockContext({ userId: undefined });

      const result = await middleware(c, mockNext);

      expect(result).toEqual({
        data: { success: false, error: "未认证" },
        status: 401,
      });
      expect(mockNext).not.toHaveBeenCalled();
    });

    it("should return 404 if user is not found in database", async () => {
      const middleware = requireRole(["admin"]);
      const c = createMockContext({ userId: "user-123" });
      mockPrismaFindUnique.mockResolvedValue(null as any);

      const result = await middleware(c, mockNext);

      expect(result).toEqual({
        data: { success: false, error: "用户不存在" },
        status: 404,
      });
      expect(mockNext).not.toHaveBeenCalled();
    });

    it("should return 403 if user role is not in allowed roles", async () => {
      const middleware = requireRole(["admin"]);
      const c = createMockContext({ userId: "user-123" });
      mockPrismaFindUnique.mockResolvedValue({ role: "user" } as any);

      const result = await middleware(c, mockNext);

      expect(result).toEqual({
        data: { success: false, error: "权限不足，需要管理员权限" },
        status: 403,
      });
      expect(mockNext).not.toHaveBeenCalled();
    });

    it("should call next() if user role is in allowed roles", async () => {
      const middleware = requireRole(["admin"]);
      const c = createMockContext({ userId: "admin-123" });
      mockPrismaFindUnique.mockResolvedValue({ role: "admin" } as any);

      await middleware(c, mockNext);

      expect(mockNext).toHaveBeenCalled();
      expect(c.set).toHaveBeenCalledWith("userRole", "admin");
    });

    it("should allow multiple roles", async () => {
      const middleware = requireRole(["admin", "user"]);
      const c = createMockContext({ userId: "user-456" });
      mockPrismaFindUnique.mockResolvedValue({ role: "user" } as any);

      await middleware(c, mockNext);

      expect(mockNext).toHaveBeenCalled();
      expect(c.set).toHaveBeenCalledWith("userRole", "user");
    });

    it("should reject if role does not match any allowed roles", async () => {
      const middleware = requireRole(["admin", "moderator"]);
      const c = createMockContext({ userId: "user-789" });
      mockPrismaFindUnique.mockResolvedValue({ role: "user" } as any);

      const result = await middleware(c, mockNext);

      expect(result).toEqual({
        data: { success: false, error: "权限不足，需要管理员权限" },
        status: 403,
      });
      expect(mockNext).not.toHaveBeenCalled();
    });
  });
});
