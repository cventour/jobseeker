import { isLoopbackHttpUrl, type ProviderId } from "@jobseeker/core";
import type { AppSettings } from "../settings.js";
import { knownNames, redactPersonalDetails, restoreValue, type RedactionResult } from "./redact.js";

const CLOUD = new Set<ProviderId>(["anthropic", "openai", "openai-compatible"]);

export const REDACTION_NOTICE =
  "Redaction cannot guarantee removing every identifying detail. Data stays on this device except calls to the AI provider you choose, and those are redacted.";

export function isCloudProvider(settings: AppSettings, provider: ProviderId): boolean {
  if (provider === "ollama" || provider === "lmstudio" || provider === "mock") return false;
  if (provider === "openai-compatible") {
    const url = settings.providers["openai-compatible"].baseUrl ?? "";
    return !isLoopbackHttpUrl(url);
  }
  return CLOUD.has(provider);
}

export function redactionEnabled(settings: AppSettings, provider: ProviderId): boolean {
  if (!settings.redactPersonalDetails) return false;
  if (!isCloudProvider(settings, provider)) return false;
  return settings.providerRedaction[provider] !== false;
}

export function needsRedactionPreview(settings: AppSettings, provider: ProviderId): boolean {
  return redactionEnabled(settings, provider) && !settings.redactionAck[provider];
}

export function redactForProvider(
  settings: AppSettings,
  provider: ProviderId,
  text: string,
  names: string[],
): RedactionResult {
  if (!redactionEnabled(settings, provider)) return { text, map: {} };
  return redactPersonalDetails(text, names);
}

export function restoreForProvider<T>(result: T, map: Record<string, string>): T {
  if (Object.keys(map).length === 0) return result;
  return restoreValue(result, map);
}

export function namesFromStore(
  displayName: string | null | undefined,
  contacts: Array<{ name: string | null }>,
): string[] {
  return knownNames(
    displayName,
    contacts.map((contact) => contact.name),
  );
}
