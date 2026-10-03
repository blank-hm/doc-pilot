import pdfParse from "pdf-parse";

/**
 * 解析 PDF buffer 以提取文本内容
 */
export async function parsePdf(buffer: Buffer): Promise<string> {
  const data = await pdfParse(buffer);
  return data.text;
}

/**
 * 从不同文件类型中解析文本内容
 */
export async function parseDocument(
  buffer: Buffer,
  fileType: string
): Promise<string> {
  switch (fileType) {
    case "application/pdf":
      return parsePdf(buffer);
    case "text/markdown":
    case "text/plain":
      return buffer.toString("utf-8");
    default:
      throw new Error(`Unsupported file type: ${fileType}`);
  }
}
