import {
  isExactHttpsHost,
  isLoopbackHttpUrl,
  type ProviderId,
  type TaskKind,
} from "@jobseeker/core";
import type { AppSettings } from "../settings.js";
import type { SecretStore } from "../secrets/keychain.js";
import { providerAccount } from "../secrets/keychain.js";
import { AnthropicProvider } from "./anthropic.js";
import { MockProvider } from "./mock.js";
import { OpenAiCompatibleProvider, OpenAiProvider } from "./openai.js";
import type { ModelProvider } from "./types.js";

function requireEnabled(settings: AppSettings, id: Exclude<ProviderId, "mock">): void {
  if (!settings.providers[id]?.enabled) {
    throw new Error(`${id} is disabled in Settings`);
  }
}

function requireLocalUrl(settings: AppSettings, url: string, label: string): void {
  if (settings.localOnly && !isLoopbackHttpUrl(url)) {
    throw new Error(`Local-only mode refuses a non-loopback ${label} URL`);
  }
}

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
    if (
      settings.localOnly &&
      (id === "anthropic" || id === "openai" || id === "openai-compatible")
    ) {
      throw new Error("Local-only mode blocks cloud providers");
    }
    requireEnabled(settings, id);
    const key = (await this.secrets.get(providerAccount(id))) ?? undefined;
    if (id === "anthropic") {
      if (!key) throw new Error("Anthropic API key is not set");
      const baseUrl = settings.providers.anthropic.baseUrl ?? "https://api.anthropic.com";
      if (!isExactHttpsHost(baseUrl, "api.anthropic.com")) {
        throw new Error("Anthropic base URL must be https://api.anthropic.com");
      }
      return new AnthropicProvider(key, baseUrl);
    }
    if (id === "openai") {
      if (!key) throw new Error("OpenAI API key is not set");
      const baseUrl = settings.providers.openai.baseUrl ?? "https://api.openai.com/v1";
      if (!isExactHttpsHost(baseUrl, "api.openai.com")) {
        throw new Error("OpenAI base URL must be https://api.openai.com");
      }
      return new OpenAiProvider(key, baseUrl);
    }
    if (id === "openai-compatible") {
      const baseUrl = settings.providers["openai-compatible"].baseUrl;
      if (!baseUrl) throw new Error("OpenAI-compatible base URL is not set");
      requireLocalUrl(settings, baseUrl, "OpenAI-compatible");
      return new OpenAiCompatibleProvider("openai-compatible", baseUrl, key);
    }
    if (id === "ollama") {
      const baseUrl = settings.providers.ollama.baseUrl ?? "http://127.0.0.1:11434/v1";
      requireLocalUrl(settings, baseUrl, "Ollama");
      return new OpenAiCompatibleProvider("ollama", baseUrl);
    }
    if (id === "lmstudio") {
      const baseUrl = settings.providers.lmstudio.baseUrl ?? "http://127.0.0.1:1234/v1";
      requireLocalUrl(settings, baseUrl, "LM Studio");
      return new OpenAiCompatibleProvider("lmstudio", baseUrl, key);
    }
    throw new Error(`Unknown provider ${id}`);
  }
}
