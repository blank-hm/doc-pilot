/**
 * Pure ranking helpers for hybrid retrieval.
 *
 * Two-stage design:
 *   1. Recall: vector search + keyword search each produce a ranked id list.
 *   2. Fusion + rerank: Reciprocal Rank Fusion (RRF) merges the lists by rank
 *      (rank-based, so it needs no score calibration between heterogeneous
 *      signals), then a lexical-coverage boost reranks the fused candidates.
 *
 * All functions here are pure so they can be unit-tested without a database.
 */

/** Standard RRF constant; dampens the influence of very top ranks. */
export const RRF_K = 60;

/** Weight of the lexical-coverage boost applied on top of the RRF score. */
export const COVERAGE_BONUS = 0.5;

/**
 * Reciprocal Rank Fusion across multiple ranked id lists.
 * score(doc) = Σ 1 / (k + rank + 1) over every list containing the doc,
 * where rank is 0-based within each list.
 */
export function rrfFuse(rankLists: string[][], k: number = RRF_K): Map<string, number> {
  const scores = new Map<string, number>();
  for (const list of rankLists) {
    list.forEach((id, rank) => {
      scores.set(id, (scores.get(id) ?? 0) + 1 / (k + rank + 1));
    });
  }
  return scores;
}

/**
 * Fraction of query terms that appear in the chunk content (case-insensitive).
 * Acts as a precision signal to complement rank-based fusion.
 */
export function computeCoverage(content: string, terms: string[]): number {
  if (terms.length === 0 || !content) return 0;
  const haystack = content.toLowerCase();
  let matched = 0;
  for (const term of terms) {
    if (haystack.includes(term.toLowerCase())) matched++;
  }
  return matched / terms.length;
}

/**
 * Final rerank score: RRF score boosted by lexical coverage.
 * A chunk that ranks well in both signals AND covers more query terms wins.
 */
export function rerankScore(
  rrf: number,
  coverage: number,
  bonus: number = COVERAGE_BONUS
): number {
  return rrf * (1 + bonus * coverage);
}
