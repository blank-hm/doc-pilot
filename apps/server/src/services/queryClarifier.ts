import { providerManager } from "../providers/providerManager.js";
import { recordLlmCall } from "../lib/observability.js";
import { createChildLogger } from "../lib/logger.js";

const log = createChildLogger("query-clarifier");

/** 问题澄清结果 */
export interface ClarificationResult {
  needsClarification: boolean;
  originalQuery: string;
  rewrittenQuery?: string;
  clarificationQuestions?: string[];
  missingInfo?: string[];
}

/** 问题澄清系统提示词 */
const CLARIFICATION_SYSTEM_PROMPT = `你是一个问题分析和澄清助手。你的任务是分析用户的问题,判断问题是否信息完整、清晰明确。

判断标准:
1. 问题是否有明确的主题和意图
2. 问题是否缺少关键上下文信息(如时间范围、具体对象、场景等)
3. 问题是否过于模糊或宽泛,需要进一步限定

输出格式(JSON):
{
  "needsClarification": true/false,
  "reason": "需要澄清的原因",
  "missingInfo": ["缺少的信息1", "缺少的信息2"],
  "clarificationQuestions": ["澄清问题1", "澄清问题2"],
  "rewrittenQuery": "重写后的完整问题(如果不需要澄清)"
}

注意:
- 如果问题已经足够清晰完整,直接返回 needsClarification: false
- 如果需要澄清,提供具体的澄清问题引导用户补充信息
- 澄清问题应该友好、简洁,最多 2-3 个
- 只输出 JSON,不要输出其他内容`;

/**
 * 分析用户问题并判断是否需要澄清
 */
export async function analyzeQuery(
  query: string,
  knowledgeBaseContext?: string
): Promise<ClarificationResult> {
  const provider = providerManager.getProvider();
  const start = Date.now();

  const userPrompt = knowledgeBaseContext
    ? `知识库背景:${knowledgeBaseContext}\n\n用户问题:${query}`
    : `用户问题:${query}`;

  try {
    const response = await provider.getClient().chat.completions.create({
      model: provider.chatModel,
      messages: [
        { role: "system", content: CLARIFICATION_SYSTEM_PROMPT },
        { role: "user", content: userPrompt },
      ],
      temperature: 0.3,
      max_tokens: 500,
    });

    const content = response.choices[0]?.message?.content || "{}";
    
    recordLlmCall({
      provider: provider.name,
      model: provider.chatModel,
      operation: "query-rewrite",
      latencyMs: Date.now() - start,
      totalTokens: response.usage?.total_tokens,
      status: "success",
    });

    // 尝试解析 JSON,如果失败则默认不需要澄清
    let parsed;
    try {
      parsed = JSON.parse(content);
    } catch {
      log.warn({ content }, "failed to parse clarification response");
      return {
        needsClarification: false,
        originalQuery: query,
        rewrittenQuery: query,
      };
    }
    
    log.info(
      { 
        originalQuery: query, 
        needsClarification: parsed.needsClarification,
        missingInfo: parsed.missingInfo 
      },
      "query analysis completed"
    );

    return {
      needsClarification: parsed.needsClarification ?? false,
      originalQuery: query,
      rewrittenQuery: parsed.rewrittenQuery,
      clarificationQuestions: parsed.clarificationQuestions || [],
      missingInfo: parsed.missingInfo || [],
    };
  } catch (error) {
    log.error({ error }, "query clarification failed");
    // 失败时默认不需要澄清,继续处理原问题
    return {
      needsClarification: false,
      originalQuery: query,
      rewrittenQuery: query,
    };
  }
}
