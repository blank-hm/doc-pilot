import { describe, it, expect } from "vitest";
import { generateToken, verifyToken } from "../../src/middleware/auth";

describe("JWT 认证工具函数", () => {
  it("generateToken: 生成有效 token", () => {
    const token = generateToken({ userId: "test-user-id", email: "test@example.com" });
    expect(token).toBeTruthy();
    expect(typeof token).toBe("string");
    expect(token.split(".")).toHaveLength(3); // JWT 三段式
  });

  it("verifyToken: 正确解析 token", () => {
    const token = generateToken({ userId: "user-123", email: "hello@test.com" });
    const payload = verifyToken(token);
    expect(payload.userId).toBe("user-123");
    expect(payload.email).toBe("hello@test.com");
  });

  it("verifyToken: 无效 token 抛出错误", () => {
    expect(() => verifyToken("invalid.token.here")).toThrow();
  });

  it("verifyToken: 过期 token 抛出错误", () => {
    // 手动构造一个过期的 token（使用 jsonwebtoken 直接签名）
    const jwt = require("jsonwebtoken");
    const expiredToken = jwt.sign(
      { userId: "expired-user", email: "expired@test.com" },
      process.env.JWT_SECRET || "doc-pilot-dev-secret-key-change-in-production",
      { expiresIn: "0s" }
    );
    // 等待 1 秒让 token 过期
    // 注意：由于 expiresIn: "0s" 立即过期，无需等待
    expect(() => verifyToken(expiredToken)).toThrow();
  });
});
