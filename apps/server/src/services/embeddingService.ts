import { providerManager } from "../providers/providerManager.js";

/**
 * Generate embedding for a single text using the active provider
 */
export async function generateEmbedding(text: string): Promise<number[]> {
  const provider = providerManager.getProvider();
  return provider.generateEmbedding(text);
}

/**
 * Generate embeddings for multiple texts in batch using the active provider
 */
export async function generateEmbeddings(
  texts: string[]
): Promise<number[][]> {
  const provider = providerManager.getProvider();
  return provider.generateEmbeddings(texts);
}
