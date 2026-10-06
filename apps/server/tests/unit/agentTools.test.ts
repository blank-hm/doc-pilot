import { describe, it, expect, vi } from "vitest";

// Mock 依赖模块以避免 OpenAI 客户端初始化
vi.mock("../../src/services/retrievalService", () => ({
  retrieveContext: vi.fn().mockResolvedValue([]),
}));

vi.mock("../../src/db/client", () => ({
  prisma: {
    knowledgeBase: { findMany: vi.fn().mockResolvedValue([]) },
  },
}));

import { getToolDefinitions, executeTool, TOOL_REGISTRY } from "../../src/agent/tools";

describe("Agent 工具定义", () => {
  it("应返回所有工具的 OpenAI function 定义", () => {
    const tools = getToolDefinitions();
    expect(tools).toHaveLength(Object.keys(TOOL_REGISTRY).length);
    expect(tools.length).toBeGreaterThanOrEqual(4);

    for (const tool of tools) {
      expect(tool.type).toBe("function");
      expect(tool.function.name).toBeTruthy();
      expect(tool.function.description).toBeTruthy();
    }
  });

  it("每个工具定义包含 name 和 parameters", () => {
    const tools = getToolDefinitions();
    for (const tool of tools) {
      expect(tool.function.name).toMatch(/^[a-z_]+$/);
      expect(tool.function.parameters).toBeDefined();
      expect(tool.function.parameters!.type).toBe("object");
    }
  });
});

describe("Agent 工具执行", () => {
  it("calculator: 基本运算", async () => {
    const result = await executeTool("calculator", { expression: "2 + 3 * 4" });
    expect(result).toContain("14");
  });

  it("calculator: 幂运算", async () => {
    const result = await executeTool("calculator", { expression: "2 ** 10" });
    expect(result).toContain("1024");
  });

  it("calculator: 错误表达式", async () => {
    const result = await executeTool("calculator", { expression: "1/0" });
    // Infinity 也是有效结果
    expect(result).toContain("Infinity");
  });

  it("get_current_time: 返回当前时间", async () => {
    const result = await executeTool("get_current_time", {});
    expect(result).toContain("当前时间");
    expect(result).toContain("202"); // 年份包含 202x
  });

  it("未知工具: 返回错误信息", async () => {
    const result = await executeTool("nonexistent_tool", {});
    expect(result).toContain("错误");
    expect(result).toContain("未知工具");
  });
});
