/**
 * 用于混合（关键词）检索的轻量级查询分词器。
 *
 * 无需任何外部分词库即可同时处理拉丁文本与中日韩文本：
 * - 长度 >= 2 的拉丁/数字串转为小写词元。
 * - 中日韩连续串会保留整串，并额外生成滑动二元组（bigram），因为中文没有
 *   空格、且整段长串很少能与 chunk 逐字匹配；二元组能显著提升子串召回。
 *
 * 纯函数且结果确定。结果数量设有上限，以保持 SQL 数组较小。
 */
const MAX_TERMS = 32;

export function tokenizeQuery(query: string): string[] {
  if (!query) return [];

  const terms = new Set<string>();

  // 拉丁词 / 数字（>= 2 字符），转为小写
  const latin = query.match(/[a-zA-Z0-9_]{2,}/g) ?? [];
  for (const w of latin) terms.add(w.toLowerCase());

  // 中日韩连续串（>= 2 字符）：保留整串并添加二元组
  const cjkRuns = query.match(/[\u4e00-\u9fa5]{2,}/g) ?? [];
  for (const run of cjkRuns) {
    terms.add(run);
    for (let i = 0; i + 2 <= run.length; i++) {
      terms.add(run.slice(i, i + 2));
    }
  }

  return Array.from(terms).slice(0, MAX_TERMS);
}
