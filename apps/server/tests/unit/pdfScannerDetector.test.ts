import { describe, it, expect } from "vitest";
import { detectScannedPdf } from "../../src/pipeline/pdfScannerDetector";

describe("PDF Scanner Detector", () => {
  // 创建一个最小的"正常" PDF（包含文本）
  // 注意：这是一个简化的测试，实际 PDF 格式更复杂
  // 这里主要测试函数的逻辑和错误处理
  
  it("should handle invalid PDF buffer gracefully", async () => {
    const invalidBuffer = Buffer.from("not a valid pdf");
    const result = await detectScannedPdf(invalidBuffer);
    
    // 无效 PDF 应该返回检测失败，不抛出异常
    expect(result.isScanned).toBe(false);
    expect(result.confidence).toBe(0);
    expect(result.reason).toContain("检测失败");
  });

  it("should return correct structure", async () => {
    const invalidBuffer = Buffer.from("test");
    const result = await detectScannedPdf(invalidBuffer);
    
    // 验证返回结构
    expect(result).toHaveProperty("isScanned");
    expect(result).toHaveProperty("confidence");
    expect(result).toHaveProperty("reason");
    expect(result).toHaveProperty("textLength");
    expect(result).toHaveProperty("pageCount");
  });

  it("should handle empty buffer", async () => {
    const emptyBuffer = Buffer.alloc(0);
    const result = await detectScannedPdf(emptyBuffer);
    
    expect(result.isScanned).toBe(false);
    expect(result.pageCount).toBe(0);
  });
});
