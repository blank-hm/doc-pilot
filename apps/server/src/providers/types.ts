import OpenAI from "openai";

/**
 * LLM Provider 接口 —— 抽象不同 AI provider（DeepSeek、Gemini 等）
 * 的 chat 与 embedding 操作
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
