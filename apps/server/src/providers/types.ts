import OpenAI from "openai";

/**
 * LLM Provider interface - abstracts chat and embedding operations
 * across different AI providers (DeepSeek, Gemini, etc.)
 */
export interface LLMProvider {
  readonly name: string;
  readonly displayName: string;
  readonly chatModel: string;
  readonly embeddingModel: string;
  readonly embeddingDimensions: number;

  getClient(): OpenAI;

  streamChat(
    messages: OpenAI.ChatCompletionMessageParam[]
  ): Promise<AsyncIterable<OpenAI.ChatCompletionChunk>>;

  createChatCompletion(options: {
    messages: OpenAI.ChatCompletionMessageParam[];
    maxTokens?: number;
  }): Promise<string>;

  generateEmbedding(text: string): Promise<number[]>;

  generateEmbeddings(texts: string[]): Promise<number[][]>;
}
