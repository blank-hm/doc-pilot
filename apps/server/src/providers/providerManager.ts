import type { LLMProvider } from "./types.js";
import { DeepSeekProvider } from "./deepseek.js";
import { GeminiProvider } from "./gemini.js";
import { SiliconFlowProvider } from "./siliconflow.js";
import { createChildLogger } from "../lib/logger.js";

const log = createChildLogger("provider");

export type ProviderName = "deepseek" | "gemini" | "siliconflow";

/**
 * Provider 管理器 —— 在运行时管理当前启用的 LLM provider。
 * 支持通过 API 在 provider 之间热切换。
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

    // 默认使用 SiliconFlow，或使用环境变量配置的 provider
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
   * 获取当前启用的 provider
   */
  getProvider(): LLMProvider {
    return this.activeProvider;
  }

  /**
   * 切换到另一个 provider
   */
  setProvider(name: ProviderName): LLMProvider {
    this.activeProvider = this.createProvider(name);
    log.info({ provider: name }, "provider switched");
    return this.activeProvider;
  }

  /**
   * 获取当前启用 provider 的名称
   */
  getActiveProviderName(): ProviderName {
    return this.activeProvider.name as ProviderName;
  }

  /**
   * 列出所有可用的 provider
   */
  getAvailableProviders(): { name: string; displayName: string }[] {
    return Array.from(this.providers.entries()).map(([name, factory]) => {
      const provider = factory();
      return { name, displayName: provider.displayName };
    });
  }
}

// 单例实例
export const providerManager = new ProviderManager();
