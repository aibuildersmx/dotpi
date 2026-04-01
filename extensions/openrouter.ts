import type { ExtensionAPI } from "@mariozechner/pi-coding-agent";

export default function (pi: ExtensionAPI) {
  pi.registerProvider("openrouter", {
    baseUrl: "https://openrouter.ai/api/v1",
    apiKey: "OPENROUTER_API_KEY",
    api: "openai-completions",
    models: [
      {
        id: "minimax/minimax-m2.5",
        name: "OR: MiniMax M2.5",
        reasoning: true,
        input: ["text"],
        cost: { input: 0.295, output: 1.2, cacheRead: 0.03, cacheWrite: 0 },
        contextWindow: 196608,
        maxTokens: 196608,
        compat: {
          supportsDeveloperRole: false,
          supportsReasoningEffort: false,
          maxTokensField: "max_tokens",
        },
      },
      ],
  });
}
