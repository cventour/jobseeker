import { api } from "./api";

export interface SettingsPayload {
  settings: {
    localOnly: boolean;
    displayName: string;
    taskModels: Record<string, { provider: string; model: string; tier: string }>;
    providers: Record<string, { enabled: boolean; baseUrl?: string; local?: boolean }>;
    providerRedaction: Record<string, boolean>;
    googleClientId: string;
    careersUrls: string[];
    linkedinUrls: string[];
    whatsappDigestEnabled?: boolean;
    whatsappChats?: string[];
    whatsappExportDir?: string;
    whatsappConsentAt?: string;
  };
  secretsBackend: string;
}

let cached: SettingsPayload | null = null;
let inflight: Promise<SettingsPayload> | null = null;

export function cachedSettings(): SettingsPayload | null {
  return cached;
}

export function rememberSettings(payload: SettingsPayload): void {
  cached = payload;
}

export function prefetchSettings(): Promise<SettingsPayload> {
  if (inflight) return inflight;
  inflight = api<SettingsPayload>("/v1/settings")
    .then((payload) => {
      cached = payload;
      return payload;
    })
    .finally(() => {
      inflight = null;
    });
  return inflight;
}
