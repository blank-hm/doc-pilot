import * as pdfjsLib from "pdfjs-dist/legacy/build/pdf.mjs";
import { createChildLogger } from "../lib/logger.js";

const log = createChildLogger("pdfScanner");

/**
 * PDF 扫描件检测结果
 */
export interface ScanDetectionResult {
  isScanned: boolean;
  confidence: number; // 0-1，越高越确定是扫描件
  reason: string;
  textLength: number;
  pageCount: number;
}

/**
 * 检测 PDF 是否为扫描件
 * 
 * 扫描件特征：
 * 1. 文本内容极少或为空（主要包含图像）
 * 2. 每页平均文本字符数很少
 * 
 * @param buffer PDF 文件 buffer
 * @returns 检测结果
 */
export async function detectScannedPdf(
  buffer: Buffer
): Promise<ScanDetectionResult> {
  try {
    log.info({ bufferLength: buffer.length }, "detectScannedPdf called");
    
    // 检查 PDF 文件头
    const header = buffer.slice(0, 10).toString("utf-8");
    log.info({ header }, "PDF header check");
    
    const loadingTask = pdfjsLib.getDocument({
      data: new Uint8Array(buffer),
      useSystemFonts: true,
    });
    
    const pdfDocument = await loadingTask.promise;
    const numPages = pdfDocument.numPages;
    
    log.info({ numPages }, "checking if PDF is scanned");
    
    let totalTextLength = 0;
    let pagesWithText = 0;
    
    // 逐页提取文本
    for (let pageNum = 1; pageNum <= numPages; pageNum++) {
      const page = await pdfDocument.getPage(pageNum);
      const textContent = await page.getTextContent();
      
      // 统计该页文本长度
      const pageText = textContent.items
        .map((item: any) => item.str)
        .join("")
        .trim();
      
      const pageTextLength = pageText.length;
      totalTextLength += pageTextLength;
      
      // 如果该页有超过 10 个字符，认为有文本内容
      if (pageTextLength > 10) {
        pagesWithText++;
      }
    }
    
    // 计算每页平均文本长度
    const avgTextPerPage = totalTextLength / numPages;
    const pagesWithTextRatio = pagesWithText / numPages;
    
    // 判断是否为扫描件
    let isScanned = false;
    let confidence = 0;
    let reason = "";
    
    // 情况 1：完全无文本
    if (totalTextLength === 0) {
      isScanned = true;
      confidence = 1.0;
      reason = "PDF 不包含任何可提取的文本内容";
    }
    // 情况 2：文本极少（每页平均少于 5 字符，且少于 30% 的页面有文本）
    else if (avgTextPerPage < 5 && pagesWithTextRatio < 0.3) {
      isScanned = true;
      confidence = 0.9;
      reason = `PDF 文本内容极少（平均每页 ${avgTextPerPage.toFixed(1)} 字符，仅 ${pagesWithText}/${numPages} 页有文本）`;
    }
    // 情况 3：文本较少（每页平均少于 10 字符，且少于 50% 的页面有文本）
    else if (avgTextPerPage < 10 && pagesWithTextRatio < 0.5) {
      isScanned = true;
      confidence = 0.7;
      reason = `PDF 文本内容较少（平均每页 ${avgTextPerPage.toFixed(1)} 字符，仅 ${pagesWithText}/${numPages} 页有文本）`;
    }
    // 正常 PDF
    else {
      isScanned = false;
      confidence = 0;
      reason = `PDF 包含正常文本（共 ${totalTextLength} 字符，${pagesWithText}/${numPages} 页有文本）`;
    }
    
    log.info(
      { 
        isScanned, 
        confidence, 
        totalTextLength, 
        pagesWithText, 
        numPages,
        avgTextPerPage: avgTextPerPage.toFixed(1)
      },
      "scan detection complete"
    );
    
    return {
      isScanned,
      confidence,
      reason,
      textLength: totalTextLength,
      pageCount: numPages,
    };
  } catch (error) {
    log.error({ err: error }, "failed to detect scanned PDF");
    // 出错时保守处理，认为不是扫描件
    return {
      isScanned: false,
      confidence: 0,
      reason: `检测失败: ${error instanceof Error ? error.message : "未知错误"}`,
      textLength: 0,
      pageCount: 0,
    };
  }
}
