import OpenAI from "openai";
import type { LLMProvider } from "./types.ts";
import { withRetry } from "../lib/retry.js";

/**
 * DeepSeek provider 实现
 */
export class DeepSeekProvider implements LLMProvider {
  readonly name = "deepseek";
  readonly displayName = "DeepSeek";
  readonly chatModel = "deepseek-chat";
  readonly embeddingModel = "text-embedding-v3";
  readonly embeddingDimensions = 768;

  private client: OpenAI;
  private embeddingClient: OpenAI;

  constructor() {
    this.client = new OpenAI({
      apiKey: process.env.DEEPSEEK_API_KEY,
      baseURL: process.env.DEEPSEEK_BASE_URL || "https://api.deepseek.com",
      // 重试由 withRetry() 显式处理，以保证日志/控制的一致性
      maxRetries: 0,
    });

    // 可用时使用独立的 embedding 配置（例如 text-embedding-v3 走 DashScope）
    const embeddingBaseURL = process.env.EMBEDDING_BASE_URL || process.env.DEEPSEEK_BASE_URL || "https://api.deepseek.com";
    const embeddingApiKey = process.env.EMBEDDING_API_KEY || process.env.DEEPSEEK_API_KEY;
    this.embeddingClient = new OpenAI({
      apiKey: embeddingApiKey,
      baseURL: embeddingBaseURL,
      maxRetries: 0,
    });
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
      { context: "deepseek.streamChat" }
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
      { context: "deepseek.createChatCompletion" }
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
      { context: "deepseek.generateEmbedding" }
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
        { context: "deepseek.generateEmbeddings" }
      );

      const sorted = response.data.sort((a, b) => a.index - b.index);
      results.push(...sorted.map((item) => item.embedding));
    }

    return results;
  }
}
