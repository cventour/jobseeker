import type { ProviderId, TaskKind } from "@jobseeker/core";
import type { AppSettings } from "../settings.js";
import type { SecretStore } from "../secrets/keychain.js";
import { providerAccount } from "../secrets/keychain.js";
import { AnthropicProvider } from "./anthropic.js";
import { MockProvider } from "./mock.js";
import { OpenAiCompatibleProvider, OpenAiProvider } from "./openai.js";
import type { ModelProvider } from "./types.js";

export class ProviderRegistry {
  constructor(
    private readonly settings: () => AppSettings,
    private readonly secrets: SecretStore,
  ) {}

  async resolve(task: TaskKind): Promise<{ provider: ModelProvider; model: string }> {
    const settings = this.settings();
    const choice = settings.taskModels[task];
    if (settings.localOnly && !["ollama", "lmstudio", "mock"].includes(choice.provider)) {
      throw new Error("Local-only mode blocks cloud providers");
    }
    const provider = await this.create(choice.provider);
    return { provider, model: choice.model };
  }

  async create(id: ProviderId): Promise<ModelProvider> {
    if (id === "mock") return new MockProvider();
    const settings = this.settings();
    if (settings.localOnly && (id === "anthropic" || id === "openai" || id === "openai-compatible")) {
      throw new Error("Local-only mode blocks cloud providers");
    }
    const key = (await this.secrets.get(providerAccount(id))) ?? undefined;
    if (id === "anthropic") {
      if (!key) throw new Error("Anthropic API key is not set");
      return new AnthropicProvider(key, settings.providers.anthropic.baseUrl);
    }
    if (id === "openai") {
      if (!key) throw new Error("OpenAI API key is not set");
      return new OpenAiProvider(key, settings.providers.openai.baseUrl);
    }
    if (id === "openai-compatible") {
      const baseUrl = settings.providers["openai-compatible"].baseUrl;
      if (!baseUrl) throw new Error("OpenAI-compatible base URL is not set");
      return new OpenAiCompatibleProvider("openai-compatible", baseUrl, key);
    }
    if (id === "ollama") {
      return new OpenAiCompatibleProvider(
        "ollama",
        settings.providers.ollama.baseUrl ?? "http://127.0.0.1:11434/v1",
      );
    }
    if (id === "lmstudio") {
      return new OpenAiCompatibleProvider(
        "lmstudio",
        settings.providers.lmstudio.baseUrl ?? "http://127.0.0.1:1234/v1",
        key,
      );
    }
    throw new Error(`Unknown provider ${id}`);
  }
}
