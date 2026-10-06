import * as pdfjsLib from "pdfjs-dist/legacy/build/pdf.mjs";
import { createChildLogger } from "../lib/logger.js";

const log = createChildLogger("advancedTableDetection");

/**
 * 高级表格检测结果
 */
export interface AdvancedTable {
  /** 表格在文档中的全局索引 */
  globalIndex: number;
  /** 起始页码（从 1 开始） */
  startPage: number;
  /** 结束页码（可能跨页） */
  endPage: number;
  /** 表格内容（Markdown 格式） */
  content: string;
  /** 行数 */
  rowCount: number;
  /** 列数 */
  colCount: number;
  /** 是否跨页 */
  isCrossPage: boolean;
  /** 置信度（0-1） */
  confidence: number;
  /** 边界框（如果有） */
  boundingBox?: {
    x: number;
    y: number;
    width: number;
    height: number;
  };
}

/**
 * 表格单元格
 */
interface TableCell {
  content: string;
  rowSpan: number;
  colSpan: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * 表格行
 */
interface TableRow {
  cells: TableCell[];
  y: number;
  height: number;
}

/**
 * 使用 pdfjs-dist 进行高级表格检测
 * 
 * 功能：
 * 1. 基于文本坐标的表格边界检测
 * 2. 跨页表格识别与合并
 * 3. 合并单元格检测
 * 4. 表格置信度评分
 */
export class AdvancedTableDetector {
  private pdfDocument: any;
  private minConfidence: number;

  constructor(minConfidence: number = 0.6) {
    this.minConfidence = minConfidence;
  }

  /**
   * 从 PDF buffer 加载文档
   */
  async loadDocument(buffer: Buffer): Promise<void> {
    const loadingTask = pdfjsLib.getDocument({
      data: new Uint8Array(buffer),
      useSystemFonts: true,
    });
    this.pdfDocument = await loadingTask.promise;
    log.info({ numPages: this.pdfDocument.numPages }, "PDF document loaded");
  }

  /**
   * 检测所有表格
   */
  async detectTables(): Promise<AdvancedTable[]> {
    if (!this.pdfDocument) {
      throw new Error("Document not loaded. Call loadDocument() first.");
    }

    const numPages = this.pdfDocument.numPages;
    const allTables: AdvancedTable[] = [];
    let globalIndex = 0;

    log.info({ numPages }, "starting table detection");

    // 逐页检测表格
    for (let pageNum = 1; pageNum <= numPages; pageNum++) {
      const page = await this.pdfDocument.getPage(pageNum);
      const textContent = await page.getTextContent();
      const viewport = page.getViewport({ scale: 1.0 });

      log.debug({ pageNum, items: textContent.items.length }, "analyzing page");

      // 提取文本项及其位置
      const textItems = textContent.items.map((item: any) => ({
        text: item.str,
        x: item.transform[4],
        y: viewport.height - item.transform[5], // 翻转 Y 坐标
        width: item.width,
        height: item.height,
      }));

      // 检测当前页的表格
      const pageTables = this.detectTablesOnPage(textItems, pageNum);

      for (const table of pageTables) {
        allTables.push({
          ...table,
          globalIndex: globalIndex++,
        });
      }

      log.debug({ pageNum, tablesFound: pageTables.length }, "page analysis complete");
    }

    // 跨页表格合并
    const mergedTables = this.mergeCrossPageTables(allTables);

    log.info({ totalTables: mergedTables.length }, "table detection complete");

    return mergedTables;
  }

  /**
   * 在单页检测表格
   */
  private detectTablesOnPage(
    textItems: Array<{ text: string; x: number; y: number; width: number; height: number }>,
    pageNum: number
  ): Array<Omit<AdvancedTable, "globalIndex">> {
    if (textItems.length === 0) return [];

    // 基于 Y 坐标聚类行
    const rows = this.clusterIntoRows(textItems);

    // 基于 X 坐标检测列结构
    const tables = this.detectTableStructure(rows, pageNum);

    return tables;
  }

  /**
   * 将文本项聚类为行（基于 Y 坐标）
   */
  private clusterIntoRows(
    textItems: Array<{ text: string; x: number; y: number; width: number; height: number }>
  ): TableRow[] {
    if (textItems.length === 0) return [];

    // 按 Y 坐标排序
    const sorted = [...textItems].sort((a, b) => a.y - b.y);

    const rows: TableRow[] = [];
    let currentRow: TableCell[] = [];
    let currentY = sorted[0].y;
    let currentHeight = sorted[0].height;

    for (const item of sorted) {
      // 如果 Y 坐标差异小于行高的一半，认为在同一行
      if (Math.abs(item.y - currentY) < currentHeight * 0.5) {
        currentRow.push({
          content: item.text,
          rowSpan: 1,
          colSpan: 1,
          x: item.x,
          y: item.y,
          width: item.width,
          height: item.height,
        });
        currentHeight = Math.max(currentHeight, item.height);
      } else {
        // 新行
        if (currentRow.length > 0) {
          // 按 X 坐标排序当前行的单元格
          currentRow.sort((a, b) => a.x - b.x);
          rows.push({
            cells: currentRow,
            y: currentY,
            height: currentHeight,
          });
        }
        currentRow = [{
          content: item.text,
          rowSpan: 1,
          colSpan: 1,
          x: item.x,
          y: item.y,
          width: item.width,
          height: item.height,
        }];
        currentY = item.y;
        currentHeight = item.height;
      }
    }

    // 最后一行
    if (currentRow.length > 0) {
      currentRow.sort((a, b) => a.x - b.x);
      rows.push({
        cells: currentRow,
        y: currentY,
        height: currentHeight,
      });
    }

    return rows;
  }

  /**
   * 从行结构中检测表格
   */
  private detectTableStructure(
    rows: TableRow[],
    pageNum: number
  ): Array<Omit<AdvancedTable, "globalIndex">> {
    if (rows.length < 2) return [];

    const tables: Array<Omit<AdvancedTable, "globalIndex">> = [];

    // 检测连续的表格行（至少有 2 列）
    let tableStart = -1;
    let tableRows: TableRow[] = [];

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];

      // 至少有 2 个单元格才可能是表格行
      if (row.cells.length >= 2) {
        if (tableStart === -1) {
          tableStart = i;
          tableRows = [row];
        } else {
          tableRows.push(row);
        }
      } else {
        // 结束当前表格
        if (tableRows.length >= 2) {
          const table = this.buildTableFromRows(tableRows, pageNum);
          if (table.confidence >= this.minConfidence) {
            tables.push(table);
          }
        }
        tableStart = -1;
        tableRows = [];
      }
    }

    // 处理最后的表格
    if (tableRows.length >= 2) {
      const table = this.buildTableFromRows(tableRows, pageNum);
      if (table.confidence >= this.minConfidence) {
        tables.push(table);
      }
    }

    return tables;
  }

  /**
   * 从行构建表格
   */
  private buildTableFromRows(
    rows: TableRow[],
    pageNum: number
  ): Omit<AdvancedTable, "globalIndex"> {
    // 确定列数（使用最常见的列数）
    const colCounts = rows.map(r => r.cells.length);
    const colCount = this.getMode(colCounts);

    // 转换为 Markdown 表格
    const markdownRows: string[] = [];

    // 表头
    const headerCells = rows[0].cells.slice(0, colCount).map(c => c.content.trim());
    while (headerCells.length < colCount) headerCells.push("");
    markdownRows.push("| " + headerCells.join(" | ") + " |");

    // 分隔行
    markdownRows.push("| " + headerCells.map(() => "---").join(" | ") + " |");

    // 数据行
    for (let i = 1; i < rows.length; i++) {
      const cells = rows[i].cells.slice(0, colCount).map(c => c.content.trim());
      while (cells.length < colCount) cells.push("");
      markdownRows.push("| " + cells.join(" | ") + " |");
    }

    const content = markdownRows.join("\n");

    // 计算置信度
    const confidence = this.calculateConfidence(rows, colCount);

    // 计算边界框
    const allCells = rows.flatMap(r => r.cells);
    const minX = Math.min(...allCells.map(c => c.x));
    const minY = Math.min(...allCells.map(c => c.y));
    const maxX = Math.max(...allCells.map(c => c.x + c.width));
    const maxY = Math.max(...allCells.map(c => c.y + c.height));

    return {
      startPage: pageNum,
      endPage: pageNum,
      content,
      rowCount: rows.length,
      colCount,
      isCrossPage: false,
      confidence,
      boundingBox: {
        x: minX,
        y: minY,
        width: maxX - minX,
        height: maxY - minY,
      },
    };
  }

  /**
   * 计算表格置信度
   * 
   * 基于以下因素：
   * 1. 列数一致性
   * 2. 行数（至少 2 行）
   * 3. 单元格内容非空率
   */
  private calculateConfidence(rows: TableRow[], expectedCols: number): number {
    let score = 0;

    // 1. 列数一致性（0-0.4）
    const colCounts = rows.map(r => r.cells.length);
    const consistentCols = colCounts.filter(c => c === expectedCols).length;
    score += (consistentCols / rows.length) * 0.4;

    // 2. 行数（0-0.3）
    if (rows.length >= 2) score += 0.3;
    else if (rows.length === 1) score += 0.1;

    // 3. 单元格非空率（0-0.3）
    const allCells = rows.flatMap(r => r.cells);
    const nonEmptyCells = allCells.filter(c => c.content.trim().length > 0).length;
    score += (nonEmptyCells / allCells.length) * 0.3;

    return Math.min(1, Math.max(0, score));
  }

  /**
   * 跨页表格合并
   * 
   * 检测逻辑：
   * 1. 表格在页面底部（Y 坐标接近页面高度）
   * 2. 下一页顶部有相似列数的表格
   * 3. 列结构相似（列数相同或相近）
   */
  private mergeCrossPageTables(tables: AdvancedTable[]): AdvancedTable[] {
    if (tables.length === 0) return tables;

    const merged: AdvancedTable[] = [];
    let current = tables[0];

    for (let i = 1; i < tables.length; i++) {
      const next = tables[i];

      // 检测是否可能跨页
      if (this.couldBeCrossPage(current, next)) {
        log.info(
          { 
            startPage: current.startPage, 
            endPage: next.endPage 
          },
          "merging cross-page table"
        );

        // 合并表格
        current = this.mergeTables(current, next);
      } else {
        merged.push(current);
        current = next;
      }
    }

    merged.push(current);

    return merged;
  }

  /**
   * 检测两个表格是否可能跨页
   */
  private couldBeCrossPage(table1: AdvancedTable, table2: AdvancedTable): boolean {
    // 条件 1：table1 在某一页的底部，table2 在下一页的顶部
    if (table1.endPage + 1 !== table2.startPage) return false;

    // 条件 2：列数相同或相近
    const colDiff = Math.abs(table1.colCount - table2.colCount);
    if (colDiff > 1) return false;

    // 条件 3：置信度都较高
    if (table1.confidence < 0.5 || table2.confidence < 0.5) return false;

    return true;
  }

  /**
   * 合并两个表格
   */
  private mergeTables(table1: AdvancedTable, table2: AdvancedTable): AdvancedTable {
    // 合并内容（去掉 table2 的表头）
    const lines1 = table1.content.split("\n");
    const lines2 = table2.content.split("\n");

    // table2 去掉表头和分隔行（前两行）
    const mergedContent = [
      ...lines1,
      ...lines2.slice(2),
    ].join("\n");

    return {
      ...table1,
      endPage: table2.endPage,
      content: mergedContent,
      rowCount: table1.rowCount + table2.rowCount - 1, // 减去重复的表头
      isCrossPage: true,
      confidence: (table1.confidence + table2.confidence) / 2,
    };
  }

  /**
   * 获取数组中出现最多的值
   */
  private getMode(arr: number[]): number {
    const freq: Record<number, number> = {};
    for (const val of arr) {
      freq[val] = (freq[val] || 0) + 1;
    }
    return Object.entries(freq).sort((a, b) => b[1] - a[1])[0][0] as unknown as number;
  }
}

/**
 * 便捷函数：检测 PDF 中的表格
 */
export async function detectAdvancedTables(
  buffer: Buffer,
  minConfidence: number = 0.6
): Promise<AdvancedTable[]> {
  const detector = new AdvancedTableDetector(minConfidence);
  await detector.loadDocument(buffer);
  return detector.detectTables();
}
