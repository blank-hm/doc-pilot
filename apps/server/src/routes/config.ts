import { Hono } from "hono";
import { providerManager, type ProviderName } from "../providers/providerManager.js";

const config = new Hono();

/**
 * GET /api/config/provider
 * Get the current active provider and available providers
 */
config.get("/provider", (c) => {
  const activeProvider = providerManager.getProvider();
  const availableProviders = providerManager.getAvailableProviders();

  return c.json({
    success: true,
    data: {
      activeProvider: {
        name: activeProvider.name,
        displayName: activeProvider.displayName,
        chatModel: activeProvider.chatModel,
        embeddingModel: activeProvider.embeddingModel,
      },
      availableProviders,
    },
  });
});

/**
 * PUT /api/config/provider
 * Switch the active provider
 */
config.put("/provider", async (c) => {
  const { provider } = await c.req.json<{ provider: string }>();

  if (!provider || !["deepseek", "gemini", "siliconflow"].includes(provider)) {
    return c.json(
      { success: false, error: "Invalid provider. Must be 'deepseek', 'gemini' or 'siliconflow'" },
      400
    );
  }

  try {
    const newProvider = providerManager.setProvider(provider as ProviderName);
    return c.json({
      success: true,
      data: {
        name: newProvider.name,
        displayName: newProvider.displayName,
        chatModel: newProvider.chatModel,
        embeddingModel: newProvider.embeddingModel,
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to switch provider";
    return c.json({ success: false, error: message }, 500);
  }
});

export default config;
