/**
 * Convert a markdown-formatted string to plain text.
 *
 * Model-generated text (e.g. conversation titles) is sometimes wrapped in
 * markdown syntax such as bold, headings, links or inline code. This strips
 * the common markers so the value can be stored/rendered as plain text.
 * Intended for short strings.
 */
export function stripMarkdown(input: string): string {
  let result = input
    // images ![alt](url) -> alt, links [text](url) -> text
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    // inline code
    .replace(/`{1,3}([^`]*)`{1,3}/g, "$1");

  // Strip bold / italic / strikethrough markers repeatedly until stable, so
  // nested heterogeneous markers (e.g. "**_text_**") are fully unwrapped. Each
  // successful pass strictly shortens the string, so the loop always ends.
  const inlineMarker = /(\*{1,3}|_{1,3}|~{1,2})(.*?)\1/g;
  let previous: string;
  do {
    previous = result;
    result = result.replace(inlineMarker, "$2");
  } while (result !== previous);

  return result
    // leading blockquote / heading / list markers
    .replace(/^\s*(?:>+\s*|#{1,6}\s*|(?:[-*+]|\d+\.)\s+)/gm, "")
    // collapse leftover whitespace
    .replace(/\s+/g, " ")
    .trim();
}
