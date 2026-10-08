import pdfParse from "pdf-parse";
import { createChildLogger } from "../lib/logger.js";
import { detectAdvancedTables, type AdvancedTable } from "./advancedTableDetector.js";

const log = createChildLogger("pdfParser");

/** 文档块类型 */
export type ChunkType = "text" | "table" | "heading" | "list";

/** 解析后的文档块 */
export interface ParsedChunk {
  content: string;
  type: ChunkType;
  pageIndex?: number;
  metadata?: Record<string, unknown>;
}

/** 文档元数据 */
export interface DocumentMetadata {
  totalPages?: number;
  title?: string;
  author?: string;
  createdAt?: string;
  hasTables: boolean;
  tableCount: number;
}

/** 解析结果 */
export interface ParseResult {
  text: string;
  chunks: ParsedChunk[];
  metadata: DocumentMetadata;
}

/**
 * 计算两个字符串的相似度（基于字符重叠率）
 * 简化版 Jaccard 相似度
 */
function calculateSimilarity(str1: string, str2: string): number {
  const set1 = new Set(str1.split(""));
  const set2 = new Set(str2.split(""));
  
  const intersection = new Set([...set1].filter(x => set2.has(x)));
  const union = new Set([...set1, ...set2]);
  
  return intersection.size / union.size;
}

/**
 * 检测文本块是否为表格结构
 * 
 * 表格特征：
 * 1. 包含多行，每行有相似的分隔符（制表符、多个空格、|）
 * 2. 列数一致
 * 3. 至少有 2 行 2 列
 */
function isTableStructure(text: string): boolean {
  const lines = text.split("\n").filter(l => l.trim().length > 0);
  
  // 至少需要 3 行才可能是表格
  if (lines.length < 3) return false;
  
  // 检测常见的表格分隔符模式
  const hasPipeSeparator = lines.some(l => /\|.*\|/.test(l));
  const hasTabSeparator = lines.some(l => /\t/.test(l));
  
  // 多空格分隔：浏览器打印 PDF 的对齐空格容易误触发，
  // 要求至少一半的行都能解析出多列才算表格
  if (!hasPipeSeparator && !hasTabSeparator) {
    const multiSpaceLines = lines.filter(l => /\s{3,}/.test(l));
    if (multiSpaceLines.length < lines.length * 0.5) return false;

    const rows: string[][] = [];
    for (const line of multiSpaceLines) {
      const cells = line.split(/\s{3,}/).map(c => c.trim()).filter(c => c.length > 0);
      if (cells.length >= 2) rows.push(cells);
    }
    return rows.length >= 3;
  }
  
  // 尝试解析为表格结构
  const tableRows: string[][] = [];
  let maxCols = 0;
  
  for (const line of lines) {
    let cells: string[];
    
    if (hasPipeSeparator) {
      cells = line.split("|").map(c => c.trim()).filter(c => c.length > 0);
    } else {
      cells = line.split("\t").map(c => c.trim());
    }
    
    if (cells.length > 0) {
      tableRows.push(cells);
      maxCols = Math.max(maxCols, cells.length);
    }
  }
  
  // 至少需要 2 列 3 行才认为是表格
  return maxCols >= 2 && tableRows.length >= 3;
}

/**
 * 将文本块转换为 Markdown 表格格式
 */
function convertToMarkdownTable(text: string): string {
  const lines = text.split("\n").filter(l => l.trim().length > 0);
  const tableRows: string[][] = [];
  
  // 检测分隔符类型
  const hasPipeSeparator = lines.some(l => /\|.*\|/.test(l));
  const hasTabSeparator = lines.some(l => /\t/.test(l));
  
  for (const line of lines) {
    let cells: string[];
    
    if (hasPipeSeparator) {
      cells = line.split("|").map(c => c.trim()).filter(c => c.length > 0);
    } else if (hasTabSeparator) {
      cells = line.split("\t").map(c => c.trim());
    } else {
      cells = line.split(/\s{3,}/).map(c => c.trim());
    }
    
    if (cells.length > 0) {
      tableRows.push(cells);
    }
  }
  
  if (tableRows.length === 0) return text;
  
  // 统一列数（用空字符串填充）
  const maxCols = Math.max(...tableRows.map(r => r.length));
  const normalizedRows = tableRows.map(r => {
    while (r.length < maxCols) r.push("");
    return r;
  });
  
  // 生成 Markdown 表格
  const result: string[] = [];
  
  // 表头
  result.push("| " + normalizedRows[0].join(" | ") + " |");
  
  // 分隔行
  result.push("| " + normalizedRows[0].map(() => "---").join(" | ") + " |");
  
  // 数据行
  for (let i = 1; i < normalizedRows.length; i++) {
    result.push("| " + normalizedRows[i].join(" | ") + " |");
  }
  
  return result.join("\n");
}

/**
 * 检测是否为标题
 */
function isHeading(line: string): boolean {
  // Markdown 标题格式
  if (/^#{1,6}\s/.test(line)) return true;
  
  // 全大写且长度适中（可能是标题）
  if (line.length < 100 && line === line.toUpperCase() && /[A-Z]/.test(line)) {
    return true;
  }
  
  // 短行且后面跟着空行（可能是标题）
  if (line.length < 50 && !line.endsWith(".") && !line.endsWith("。")) {
    return false; // 需要上下文判断
  }
  
  return false;
}

/**
 * 检测是否为列表项
 */
function isListItem(line: string): boolean {
  // 无序列表
  if (/^[\s]*[-*+]\s/.test(line)) return true;
  
  // 有序列表
  if (/^[\s]*\d+[.)]\s/.test(line)) return true;
  
  // 项目符号
  if (/^[\s]*[•●○■□▪▫]/.test(line)) return true;
  
  return false;
}

/**
 * 解析 PDF buffer 并提取结构化内容
 * 
 * 增强版：同时使用基础文本检测和高级坐标检测，取两者并集
 */
export async function parsePdf(buffer: Buffer): Promise<ParseResult> {
  const data = await pdfParse(buffer);
  const fullText = data.text;
  
  log.info({ 
    textLength: fullText.length, 
    pageCount: data.numpages 
  }, "PDF parsed, analyzing structure");
  
  // 并行执行高级表格检测（基于坐标）
  let advancedTables: AdvancedTable[] = [];
  try {
    log.info("starting advanced table detection");
    advancedTables = await detectAdvancedTables(buffer, 0.6);
    log.info({ tableCount: advancedTables.length }, "advanced table detection complete");
  } catch (error) {
    log.warn({ err: error }, "advanced table detection failed, falling back to text-based detection");
  }
  
  // 按段落分割：优先双换行，若整篇不到 2 段则退化为单换行
  let paragraphs = fullText.split(/\n\s*\n/).filter(p => p.trim().length > 0);
  if (paragraphs.length <= 1 && fullText.includes("\n")) {
    paragraphs = fullText.split(/\n/).filter(p => p.trim().length > 0);
    log.info({ paragraphCount: paragraphs.length }, "fell back to single-newline splitting");
  }
  
  const chunks: ParsedChunk[] = [];
  let tableCount = 0;
  
  // 如果有高级表格检测结果，先添加它们
  if (advancedTables.length > 0) {
    log.info({ count: advancedTables.length }, "adding advanced detected tables");
    for (const table of advancedTables) {
      chunks.push({
        content: table.content,
        type: "table",
        pageIndex: table.startPage,
        metadata: {
          detectionMethod: "coordinate-based",
          confidence: table.confidence,
          isCrossPage: table.isCrossPage,
          rowCount: table.rowCount,
          colCount: table.colCount,
          boundingBox: table.boundingBox,
        },
      });
      tableCount++;
    }
  }
  
  for (const para of paragraphs) {
    const trimmed = para.trim();
    
    // 检测表格
    if (isTableStructure(trimmed)) {
      const markdownTable = convertToMarkdownTable(trimmed);
      
      // 检查是否与高级表格重复（简单去重：如果内容相似度很高则跳过）
      const isDuplicate = advancedTables.some(t => {
        const similarity = calculateSimilarity(t.content, markdownTable);
        return similarity > 0.7;
      });
      
      if (!isDuplicate) {
        chunks.push({
          content: markdownTable,
          type: "table",
          metadata: { 
            originalLength: trimmed.length,
            convertedToMarkdown: true,
            detectionMethod: "text-based",
          },
        });
        tableCount++;
        log.debug({ tableIndex: tableCount }, "table detected and converted");
      } else {
        // 与高级表格去重后，降级为普通文本而非丢弃
        chunks.push({ content: trimmed, type: "text" });
        log.debug("deduplicated table, falling back to text");
      }
    } 
    // 检测标题
    else if (isHeading(trimmed)) {
      chunks.push({
        content: trimmed,
        type: "heading",
      });
    } 
    // 检测列表
    else if (trimmed.split("\n").some(isListItem)) {
      chunks.push({
        content: trimmed,
        type: "list",
      });
    } 
    // 普通文本
    else {
      chunks.push({
        content: trimmed,
        type: "text",
      });
    }
  }
  
  // 提取元数据
  const metadata: DocumentMetadata = {
    totalPages: data.numpages,
    title: data.info?.Title || undefined,
    author: data.info?.Author || undefined,
    createdAt: data.info?.CreationDate || undefined,
    hasTables: tableCount > 0,
    tableCount,
  };
  
  log.info({ 
    chunkCount: chunks.length, 
    tableCount,
    advancedTableCount: advancedTables.length,
    metadata 
  }, "document structure analysis complete");
  
  return {
    text: fullText,
    chunks,
    metadata,
  };
}

/**
 * 分析纯文本/Markdown 内容的结构
 */
function analyzeTextStructure(text: string): ParseResult {
  // 按段落分割（双换行）
  const paragraphs = text.split(/\n\s*\n/).filter(p => p.trim().length > 0);
  
  const chunks: ParsedChunk[] = [];
  let tableCount = 0;
  
  for (const para of paragraphs) {
    const trimmed = para.trim();
    
    // 检测表格
    if (isTableStructure(trimmed)) {
      const markdownTable = convertToMarkdownTable(trimmed);
      chunks.push({
        content: markdownTable,
        type: "table",
        metadata: { 
          originalLength: trimmed.length,
          convertedToMarkdown: true 
        },
      });
      tableCount++;
      log.debug({ tableIndex: tableCount }, "table detected in text/markdown");
    } 
    // 检测标题
    else if (isHeading(trimmed)) {
      chunks.push({
        content: trimmed,
        type: "heading",
      });
    } 
    // 检测列表
    else if (trimmed.split("\n").some(isListItem)) {
      chunks.push({
        content: trimmed,
        type: "list",
      });
    } 
    // 普通文本
    else {
      chunks.push({
        content: trimmed,
        type: "text",
      });
    }
  }
  
  const metadata: DocumentMetadata = {
    hasTables: tableCount > 0,
    tableCount,
  };
  
  log.info({ 
    chunkCount: chunks.length, 
    tableCount,
  }, "text/markdown structure analysis complete");
  
  return {
    text,
    chunks,
    metadata,
  };
}

/**
 * 从不同文件类型中解析文本内容（向后兼容）
 */
export async function parseDocument(
  buffer: Buffer,
  fileType: string
): Promise<string> {
  switch (fileType) {
    case "application/pdf": {
      const result = await parsePdf(buffer);
      return result.text;
    }
    case "text/markdown":
    case "text/plain":
      return buffer.toString("utf-8");
    default:
      throw new Error(`Unsupported file type: ${fileType}`);
  }
}

/**
 * 从不同文件类型中解析结构化内容（新接口）
 */
export async function parseDocumentStructured(
  buffer: Buffer,
  fileType: string
): Promise<ParseResult> {
  switch (fileType) {
    case "application/pdf":
      return parsePdf(buffer);
    case "text/markdown":
    case "text/plain": {
      const text = buffer.toString("utf-8");
      return analyzeTextStructure(text);
    }
    default:
      throw new Error(`Unsupported file type: ${fileType}`);
  }
}
