/**
 * 将 markdown 格式的字符串转换为纯文本。
 *
 * 模型生成的文本（如对话标题）有时会被包裹在 markdown 语法中，例如加粗、
 * 标题、链接或行内代码。此函数会剥离这些常见标记，使结果可作为纯文本存储/渲染。
 * 适用于较短的字符串。
 */
export function stripMarkdown(input: string): string {
  let result = input
    // 图片 ![alt](url) -> alt，链接 [text](url) -> text
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    // 行内代码
    .replace(/`{1,3}([^`]*)`{1,3}/g, "$1");

  // 反复剥离加粗 / 斜体 / 删除线标记直到稳定，使嵌套的异构标记
  // （如 "**_text_**"）被完全展开。每一轮成功替换都会严格缩短字符串，
  // 因此循环必然会终止。
  const inlineMarker = /(\*{1,3}|_{1,3}|~{1,2})(.*?)\1/g;
  let previous: string;
  do {
    previous = result;
    result = result.replace(inlineMarker, "$2");
  } while (result !== previous);

  return result
    // 行首的引用 / 标题 / 列表标记
    .replace(/^\s*(?:>+\s*|#{1,6}\s*|(?:[-*+]|\d+\.)\s+)/gm, "")
    // 折叠多余空白
    .replace(/\s+/g, " ")
    .trim();
}
