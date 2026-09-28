import OpenAI from "openai";
import { HttpsProxyAgent } from "https-proxy-agent";
import type { LLMProvider } from "./types.js";
import { withRetry } from "../lib/retry.js";

/**
 * Google Gemini provider implementation (via OpenAI-compatible API)
 */
export class GeminiProvider implements LLMProvider {
  readonly name = "gemini";
  readonly displayName = "Google Gemini";
  readonly chatModel: string;
  readonly embeddingModel: string;
  readonly embeddingDimensions: number;

  private client: OpenAI;

  constructor() {
    const proxyUrl = process.env.HTTPS_PROXY || process.env.HTTP_PROXY;
    this.client = new OpenAI({
      apiKey: process.env.GEMINI_API_KEY,
      baseURL:
        process.env.GEMINI_BASE_URL ||
        "https://generativelanguage.googleapis.com/v1beta/openai",
      // Retries are handled explicitly by withRetry() for consistent logging/control
      maxRetries: 0,
      ...(proxyUrl ? { httpAgent: new HttpsProxyAgent(proxyUrl) } : {}),
    });

    // Model names configurable via env to avoid code changes when Google retires models
    this.chatModel = process.env.GEMINI_CHAT_MODEL || "gemini-flash-latest";
    this.embeddingModel =
      process.env.GEMINI_EMBEDDING_MODEL || "gemini-embedding-001";
    this.embeddingDimensions = Number(process.env.GEMINI_EMBEDDING_DIMENSIONS) || 768;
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
      { context: "gemini.streamChat" }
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
      { context: "gemini.createChatCompletion" }
    );
    return response.choices[0]?.message?.content?.trim() || "";
  }

  async generateEmbedding(text: string): Promise<number[]> {
    const response = await withRetry(
      () =>
        this.client.embeddings.create({
          model: this.embeddingModel,
          input: text.trim(),
          dimensions: this.embeddingDimensions,
        }),
      { context: "gemini.generateEmbedding" }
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
          this.client.embeddings.create({
            model: this.embeddingModel,
            input: batch,
            dimensions: this.embeddingDimensions,
          }),
        { context: "gemini.generateEmbeddings" }
      );

      const sorted = response.data.sort((a, b) => a.index - b.index);
      results.push(...sorted.map((item) => item.embedding));
    }

    return results;
  }
}
