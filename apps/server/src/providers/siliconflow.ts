import OpenAI from "openai";
import type { LLMProvider } from "./types.ts";
import { withRetry } from "../lib/retry.js";

/**
 * SiliconFlow provider 实现（OpenAI 兼容）。
 *
 * Chat 由 SiliconFlow 提供（https://api.siliconflow.cn/v1），其提供
 * 永久免费的小模型（Qwen/GLM/DeepSeek 9B 及以下）以及注册赠额。
 *
 * Embedding 有意复用共享的 DashScope 配置
 * （EMBEDDING_BASE_URL / EMBEDDING_API_KEY，text-embedding-v3 @768），
 * 使向量与固定的 `vector(768)` 列及已建索引的文档保持兼容 ——
 * 切换到该 provider 时无需重新建索引。
 */
export class SiliconFlowProvider implements LLMProvider {
  readonly name = "siliconflow";
  readonly displayName = "SiliconFlow";
  readonly chatModel: string;
  readonly embeddingModel: string;
  readonly embeddingDimensions: number;

  private client: OpenAI;
  private embeddingClient: OpenAI;

  constructor() {
    this.client = new OpenAI({
      apiKey: process.env.SILICONFLOW_API_KEY,
      baseURL: process.env.SILICONFLOW_BASE_URL || "https://api.siliconflow.cn/v1",
      // 重试由 withRetry() 显式处理，以保证日志/控制的一致性
      maxRetries: 0,
    });

    // 免费 chat 模型，可通过环境变量配置，因为 SiliconFlow 的免费阵容会变化。
    this.chatModel = process.env.SILICONFLOW_CHAT_MODEL || "Qwen/Qwen2.5-7B-Instruct";

    // 复用共享的 DashScope embedding 端点（768 维）以兼容数据库。
    const embeddingBaseURL =
      process.env.EMBEDDING_BASE_URL || "https://dashscope.aliyuncs.com/compatible-mode/v1";
    const embeddingApiKey = process.env.EMBEDDING_API_KEY;
    this.embeddingClient = new OpenAI({
      apiKey: embeddingApiKey,
      baseURL: embeddingBaseURL,
      maxRetries: 0,
    });
    this.embeddingModel = process.env.EMBEDDING_MODEL || "text-embedding-v3";
    this.embeddingDimensions = Number(process.env.EMBEDDING_DIMENSIONS) || 768;
  }

  getClient(): OpenAI {
    return this.client;
  }

  async streamChat(
    messages: OpenAI.ChatCompletionMessageParam[]
  ): Promise<AsyncIterable<OpenAI.ChatCompletionChunk>> {
    return withRetry(
      () =>
        this.client.chat.completions.create({
          model: this.chatModel,
          messages,
          stream: true,
        }),
      { context: "siliconflow.streamChat" }
    );
  }

  async createChatCompletion(options: {
    messages: OpenAI.ChatCompletionMessageParam[];
    maxTokens?: number;
  }): Promise<string> {
    const response = await withRetry(
      () =>
        this.client.chat.completions.create({
          model: this.chatModel,
          messages: options.messages,
          max_tokens: options.maxTokens,
        }),
      { context: "siliconflow.createChatCompletion" }
    );
    return response.choices[0]?.message?.content?.trim() || "";
  }

  async generateEmbedding(text: string): Promise<number[]> {
    const response = await withRetry(
      () =>
        this.embeddingClient.embeddings.create({
          model: this.embeddingModel,
          input: text.trim(),
          dimensions: this.embeddingDimensions,
        }),
      { context: "siliconflow.generateEmbedding" }
    );
    return response.data[0].embedding;
  }

  async generateEmbeddings(texts: string[]): Promise<number[][]> {
    const batchSize = 20;
    const results: number[][] = [];

    for (let i = 0; i < texts.length; i += batchSize) {
      const batch = texts.slice(i, i + batchSize);
      const response = await withRetry(
        () =>
          this.embeddingClient.embeddings.create({
            model: this.embeddingModel,
            input: batch,
            dimensions: this.embeddingDimensions,
          }),
        { context: "siliconflow.generateEmbeddings" }
      );

      const sorted = response.data.sort((a, b) => a.index - b.index);
      results.push(...sorted.map((item) => item.embedding));
    }

    return results;
  }
}
