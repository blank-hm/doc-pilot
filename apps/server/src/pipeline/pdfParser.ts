import pdfParse from "pdf-parse";

/**
 * Parse PDF buffer to extract text content
 */
export async function parsePdf(buffer: Buffer): Promise<string> {
  const data = await pdfParse(buffer);
  return data.text;
}

/**
 * Parse text content from different file types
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
