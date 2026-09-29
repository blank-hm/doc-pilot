import type { LLMProvider } from "./types.js";
import { DeepSeekProvider } from "./deepseek.js";
import { GeminiProvider } from "./gemini.js";
import { SiliconFlowProvider } from "./siliconflow.js";
import { createChildLogger } from "../lib/logger.js";

const log = createChildLogger("provider");

export type ProviderName = "deepseek" | "gemini" | "siliconflow";

/**
 * Provider manager - manages the active LLM provider at runtime.
 * Supports hot-switching between providers via API.
 */
class ProviderManager {
  private activeProvider: LLMProvider;
  private providers: Map<ProviderName, () => LLMProvider>;

  constructor() {
    this.providers = new Map<ProviderName, () => LLMProvider>([
      ["deepseek", () => new DeepSeekProvider() as LLMProvider],
      ["gemini", () => new GeminiProvider() as LLMProvider],
      ["siliconflow", () => new SiliconFlowProvider() as LLMProvider],
    ]);

    // Default to SiliconFlow, or use env-configured provider
    const defaultProvider = (process.env.DEFAULT_PROVIDER as ProviderName) || "siliconflow";
    this.activeProvider = this.createProvider(defaultProvider);
    log.info({ provider: defaultProvider }, "provider manager initialized");
  }

  private createProvider(name: ProviderName): LLMProvider {
    const factory = this.providers.get(name);
    if (!factory) {
      throw new Error(`Unknown provider: ${name}`);
    }
    return factory();
  }

  /**
   * Get the currently active provider
   */
  getProvider(): LLMProvider {
    return this.activeProvider;
  }

  /**
   * Switch to a different provider
   */
  setProvider(name: ProviderName): LLMProvider {
    this.activeProvider = this.createProvider(name);
    log.info({ provider: name }, "provider switched");
    return this.activeProvider;
  }

  /**
   * Get the name of the active provider
   */
  getActiveProviderName(): ProviderName {
    return this.activeProvider.name as ProviderName;
  }

  /**
   * List all available providers
   */
  getAvailableProviders(): { name: string; displayName: string }[] {
    return Array.from(this.providers.entries()).map(([name, factory]) => {
      const provider = factory();
      return { name, displayName: provider.displayName };
    });
  }
}

// Singleton instance
export const providerManager = new ProviderManager();
