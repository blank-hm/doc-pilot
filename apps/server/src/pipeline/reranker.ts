/**
 * 用于混合检索的纯排序辅助函数。
 *
 * 两阶段设计：
 *   1. 召回：向量检索 + 关键词检索各自产出一个按序排列的 id 列表。
 *   2. 融合 + 重排：倒数排名融合（RRF）按排名合并各列表
 *      （基于排名，因此无需在异构信号之间做分数校准），
 *      随后用词面覆盖率加成对融合后的候选进行重排。
 *
 * 这里的所有函数都是纯函数，因此无需数据库即可进行单元测试。
 */

/** 标准 RRF 常数；用于削弱最靠前排名的影响。 */
export const RRF_K = 60;

/** 在 RRF 分数之上叠加的词面覆盖率加成的权重。 */
export const COVERAGE_BONUS = 0.5;

/**
 * 对多个按序排列的 id 列表做倒数排名融合。
 * score(doc) = Σ 1 / (k + rank + 1)，对包含该 doc 的每个列表求和，
 * 其中 rank 在每个列表内从 0 开始计数。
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
 * 出现在 chunk 内容中的查询词占比（大小写不敏感）。
 * 作为精确率信号，补充基于排名的融合。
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
 * 最终重排分数：RRF 分数按词面覆盖率加成。
 * 在两个信号上都排名靠前、且覆盖更多查询词的 chunk 胜出。
 */
export function rerankScore(
  rrf: number,
  coverage: number,
  bonus: number = COVERAGE_BONUS
): number {
  return rrf * (1 + bonus * coverage);
}
