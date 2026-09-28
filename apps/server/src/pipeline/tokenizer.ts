/**
 * Lightweight query tokenizer for hybrid (keyword) retrieval.
 *
 * Handles both Latin text and CJK text without any external segmentation
 * library:
 * - Latin/digit runs of length >= 2 become lowercase terms.
 * - CJK runs become a whole term plus sliding bigrams, because Chinese has no
 *   spaces and a whole long run rarely matches a chunk verbatim; bigrams give
 *   much better substring recall.
 *
 * Pure and deterministic. The result is capped to keep the SQL array small.
 */
const MAX_TERMS = 32;

export function tokenizeQuery(query: string): string[] {
  if (!query) return [];

  const terms = new Set<string>();

  // Latin words / numbers (>= 2 chars), lowercased
  const latin = query.match(/[a-zA-Z0-9_]{2,}/g) ?? [];
  for (const w of latin) terms.add(w.toLowerCase());

  // CJK runs (>= 2 chars): keep the whole run and add bigrams
  const cjkRuns = query.match(/[\u4e00-\u9fa5]{2,}/g) ?? [];
  for (const run of cjkRuns) {
    terms.add(run);
    for (let i = 0; i + 2 <= run.length; i++) {
      terms.add(run.slice(i, i + 2));
    }
  }

  return Array.from(terms).slice(0, MAX_TERMS);
}
