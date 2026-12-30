import type { ModelTier, ProviderId, SettingsPatch, TaskKind } from "@jobseeker/core";
import type { JobStore } from "./db/store.js";

export interface TaskModelChoice {
  provider: ProviderId;
  model: string;
  tier: ModelTier;
}

export interface ProviderConfig {
  enabled: boolean;
  baseUrl?: string;
  local?: boolean;
}

export interface AppSettings {
  localOnly: boolean;
  redactPersonalDetails: boolean;
  keepUnreadChatsUnread: boolean;
  ignorePrivateConversations: boolean;
  timezone: string;
  displayName: string;
  googleClientId: string;
  gmailBackfillMonths: number;
  dailyRunAt: string;
  jobSearchQuery: string;
  careersUrls: string[];
  linkedinUrls: string[];
  whatsappDigestEnabled: boolean;
  whatsappChats: string[];
  whatsappExportDir: string;
  whatsappConsentAt: string;
  onboardingComplete: boolean;
  targetRoles: string;
  cvDefaults: Record<string, string>;
  providerRedaction: Partial<Record<ProviderId, boolean>>;
  redactionAck: Partial<Record<ProviderId, boolean>>;
  taskModels: Record<TaskKind, TaskModelChoice>;
  providers: Record<Exclude<ProviderId, "mock">, ProviderConfig>;
}

export const DEFAULT_SETTINGS: AppSettings = {
  localOnly: false,
  redactPersonalDetails: true,
  keepUnreadChatsUnread: true,
  ignorePrivateConversations: true,
  timezone: "Asia/Dubai",
  displayName: "",
  googleClientId: "",
  gmailBackfillMonths: 12,
  dailyRunAt: "",
  jobSearchQuery: "",
  careersUrls: [],
  linkedinUrls: [],
  whatsappDigestEnabled: false,
  whatsappChats: [],
  whatsappExportDir: "",
  whatsappConsentAt: "",
  onboardingComplete: false,
  targetRoles: "",
  cvDefaults: {},
  providerRedaction: {
    anthropic: true,
    openai: true,
    "openai-compatible": true,
  },
  redactionAck: {},
  taskModels: {
    cvFit: { provider: "mock", model: "mock-strong", tier: "strong" },
    morningBrief: { provider: "mock", model: "mock-fast", tier: "fast" },
    draft: { provider: "mock", model: "mock-strong", tier: "strong" },
  },
  providers: {
    anthropic: { enabled: false },
    openai: { enabled: false },
    "openai-compatible": { enabled: false, baseUrl: "http://127.0.0.1:1234/v1" },
    ollama: { enabled: true, baseUrl: "http://127.0.0.1:11434/v1" },
    lmstudio: { enabled: false, baseUrl: "http://127.0.0.1:1234/v1" },
  },
};

const SETTINGS_KEY = "app";

export function loadSettings(store: JobStore): AppSettings {
  const raw = store.getSetting(SETTINGS_KEY);
  if (!raw) return structuredClone(DEFAULT_SETTINGS);
  try {
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      taskModels: { ...DEFAULT_SETTINGS.taskModels, ...parsed.taskModels },
      providers: { ...DEFAULT_SETTINGS.providers, ...parsed.providers },
      providerRedaction: { ...DEFAULT_SETTINGS.providerRedaction, ...parsed.providerRedaction },
      redactionAck: { ...DEFAULT_SETTINGS.redactionAck, ...parsed.redactionAck },
    };
  } catch {
    return structuredClone(DEFAULT_SETTINGS);
  }
}

export function saveSettings(store: JobStore, settings: AppSettings): AppSettings {
  store.setSetting(SETTINGS_KEY, JSON.stringify(settings));
  if (settings.displayName) {
    store.setProfile({ display_name: settings.displayName });
  }
  return settings;
}

export function modelMatchesProvider(provider: string, model: string): boolean {
  const name = model.trim().toLowerCase();
  if (!name) return false;
  if (provider === "anthropic") return name.startsWith("claude");
  if (provider === "openai") return !name.startsWith("claude");
  return true;
}

const PROVIDER_LABELS: Record<string, string> = {
  anthropic: "Anthropic",
  openai: "OpenAI",
  "openai-compatible": "OpenAI-compatible",
  ollama: "Ollama",
  lmstudio: "LM Studio",
  mock: "Mock",
};

export function providerDisplayName(provider: string): string {
  return PROVIDER_LABELS[provider] ?? provider;
}

export function modelProviderMismatchMessage(provider: string, model: string): string {
  const label = providerDisplayName(provider);
  const article = /^[aeiou]/i.test(label) ? "an" : "a";
  return `${model} isn't ${article} ${label} model. Pick ${article} ${label} model.`;
}

export function applySettingsPatch(
  store: JobStore,
  patch: SettingsPatch &
    Partial<Pick<AppSettings, "whatsappDigestEnabled" | "whatsappChats" | "whatsappConsentAt">>,
): AppSettings {
  const current = loadSettings(store);
  const next: AppSettings = {
    ...current,
    ...patch,
    taskModels: { ...current.taskModels, ...patch.taskModels } as AppSettings["taskModels"],
    providers: { ...current.providers, ...patch.providers } as AppSettings["providers"],
    providerRedaction: { ...current.providerRedaction, ...patch.providerRedaction },
    redactionAck: current.redactionAck,
  };
  if (next.localOnly) {
    for (const task of Object.keys(next.taskModels) as TaskKind[]) {
      const choice = next.taskModels[task];
      if (
        choice.provider !== "ollama" &&
        choice.provider !== "lmstudio" &&
        choice.provider !== "mock"
      ) {
        next.taskModels[task] = {
          provider: "ollama",
          model: choice.tier === "strong" ? "llama3.1" : "llama3.2",
          tier: choice.tier,
        };
      }
    }
  }
  return saveSettings(store, next);
}

export function acknowledgeRedaction(store: JobStore, provider: string): AppSettings {
  const current = loadSettings(store);
  return saveSettings(store, {
    ...current,
    redactionAck: { ...current.redactionAck, [provider]: true },
  });
}

export function destinationLabel(settings: AppSettings, task: TaskKind): string {
  if (settings.localOnly) return "local model only";
  const choice = settings.taskModels[task];
  return `${choice.provider} / ${choice.model}`;
}
