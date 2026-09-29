import OpenAI from "openai";
import type { LLMProvider } from "./types.ts";
import { withRetry } from "../lib/retry.js";

/**
 * SiliconFlow provider implementation (OpenAI-compatible).
 *
 * Chat is served by SiliconFlow (https://api.siliconflow.cn/v1), which offers
 * permanently-free small models (Qwen/GLM/DeepSeek 9B 及以下) plus 注册赠额。
 *
 * Embeddings intentionally reuse the shared DashScope config
 * (EMBEDDING_BASE_URL / EMBEDDING_API_KEY, text-embedding-v3 @768) so that
 * vectors stay compatible with the fixed `vector(768)` column and existing
 * indexed documents — no re-indexing needed when switching to this provider.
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
      // Retries are handled explicitly by withRetry() for consistent logging/control
      maxRetries: 0,
    });

    // Free chat model, configurable via env since SiliconFlow's free lineup evolves.
    this.chatModel = process.env.SILICONFLOW_CHAT_MODEL || "Qwen/Qwen2.5-7B-Instruct";

    // Reuse the shared DashScope embedding endpoint (768-dim) for DB compatibility.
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
