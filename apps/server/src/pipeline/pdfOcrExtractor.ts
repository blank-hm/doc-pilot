import * as pdfjsLib from "pdfjs-dist/legacy/build/pdf.mjs";
import { createCanvas } from "@napi-rs/canvas";
import Tesseract from "tesseract.js";
import { createChildLogger } from "../lib/logger.js";

const log = createChildLogger("pdfOcr");

/**
 * OCR 提取结果
 */
export interface OcrResult {
  /** 全文文本（所有页面拼接） */
  text: string;
  /** 总页数 */
  pageCount: number;
  /** 每页的文本内容 */
  pageTexts: string[];
  /** 每页的 OCR 置信度 (0-1) */
  pageConfidences: number[];
  /** 整体平均置信度 */
  averageConfidence: number;
}

/**
 * 自定义 Canvas 工厂，使用 @napi-rs/canvas 替代 canvas 包。
 * @napi-rs/canvas 提供预编译二进制，无需本地编译，跨平台兼容性更好。
 * pdfjs-dist 的 Node.js 构建默认使用 canvas 包，需要通过 canvasFactory 注入替代实现。
 */
class NapiCanvasFactory {
  create(width: number, height: number) {
    const canvas = createCanvas(width, height);
    const context = canvas.getContext("2d");
    return { canvas, context };
  }

  reset(canvasAndContext: any, width: number, height: number) {
    // @napi-rs/canvas 不支持动态 resize，需要重新创建
    const newCanvas = createCanvas(width, height);
    canvasAndContext.canvas = newCanvas;
    canvasAndContext.context = newCanvas.getContext("2d");
  }

  destroy(canvasAndContext: any) {
    canvasAndContext.canvas = null;
    canvasAndContext.context = null;
  }
}

/**
 * 对扫描件 PDF 执行 OCR 文字识别。
 *
 * 流程：
 * 1. 使用 pdfjs-dist 加载 PDF
 * 2. 逐页渲染到 @napi-rs/canvas（2x 缩放提升 OCR 精度）
 * 3. 将 canvas 导出为 PNG buffer，传给 Tesseract.js 识别
 * 4. 拼接所有页面文本，返回完整结果
 *
 * @param buffer PDF 文件 buffer
 * @param langs OCR 语言，默认 "chi_sim+eng"（简体中文 + 英文）
 * @returns OCR 识别结果
 */
export async function ocrScannedPdf(
  buffer: Buffer,
  langs: string = "chi_sim+eng"
): Promise<OcrResult> {
  log.info({ bufferSize: buffer.length, langs }, "starting OCR extraction");

  const canvasFactory = new NapiCanvasFactory();

  const loadingTask = pdfjsLib.getDocument({
    data: new Uint8Array(buffer),
    canvasFactory: canvasFactory as any,
    useSystemFonts: true,
  });

  const pdfDocument = await loadingTask.promise;
  const numPages = pdfDocument.numPages;

  log.info({ numPages }, "PDF loaded for OCR processing");

  const pageTexts: string[] = [];
  const pageConfidences: number[] = [];

  // 创建 Tesseract worker（复用单个 worker 提升性能）
  const worker = await Tesseract.createWorker(langs);

  try {
    for (let pageNum = 1; pageNum <= numPages; pageNum++) {
      const pageStartTime = Date.now();
      log.info({ pageNum, numPages }, "processing page");

      const page = await pdfDocument.getPage(pageNum);
      // 2x 缩放提升 OCR 精度，过小会导致识别率下降
      const viewport = page.getViewport({ scale: 2.0 });

      // 渲染 PDF 页面到 canvas
      const { canvas, context } = canvasFactory.create(
        viewport.width,
        viewport.height
      );

      await page.render({
        canvasContext: context as any,
        viewport,
      }).promise;

      // 导出 canvas 为 PNG buffer
      const pngBuffer = canvas.toBuffer("image/png");

      // Tesseract OCR 识别
      const { data } = await worker.recognize(pngBuffer);
      const pageText = data.text.trim();
      const pageConfidence = data.confidence / 100; // 转为 0-1

      pageTexts.push(pageText);
      pageConfidences.push(pageConfidence);

      const elapsed = Date.now() - pageStartTime;
      log.info(
        {
          pageNum,
          textLength: pageText.length,
          confidence: pageConfidence.toFixed(3),
          elapsedMs: elapsed,
        },
        "page OCR complete"
      );

      // 释放 canvas 内存
      canvasFactory.destroy({ canvas, context });
    }
  } finally {
    await worker.terminate();
  }

  const fullText = pageTexts.join("\n\n---\n\n");
  const avgConfidence =
    pageConfidences.length > 0
      ? pageConfidences.reduce((a, b) => a + b, 0) / pageConfidences.length
      : 0;

  log.info(
    {
      pageCount: numPages,
      totalTextLength: fullText.length,
      averageConfidence: avgConfidence.toFixed(3),
    },
    "OCR extraction complete"
  );

  return {
    text: fullText,
    pageCount: numPages,
    pageTexts,
    pageConfidences,
    averageConfidence: avgConfidence,
  };
}
