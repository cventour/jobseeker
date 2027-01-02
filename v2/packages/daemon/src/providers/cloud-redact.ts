import { isLoopbackHttpUrl, type ProviderId, type TaskKind } from "@jobseeker/core";
import { DEFAULT_SETTINGS, type AppSettings } from "../settings.js";
import {
  knownNames,
  namesFromCv,
  redactPersonalDetails,
  restoreValue,
  type RedactionResult,
} from "./redact.js";

export const REDACTION_NOTICE =
  "Redaction cannot guarantee removing every identifying detail. Data stays on this device except calls to the AI provider you choose, which are redacted unless you turn redaction off for that provider.";

function localModelUrl(settings: AppSettings, provider: "ollama" | "lmstudio"): string {
  return (
    settings.providers[provider].baseUrl?.trim() ||
    DEFAULT_SETTINGS.providers[provider].baseUrl ||
    ""
  );
}

export function isCloudProvider(settings: AppSettings, provider: ProviderId): boolean {
  if (provider === "mock") return false;
  if (provider === "ollama" || provider === "lmstudio") {
    return !isLoopbackHttpUrl(localModelUrl(settings, provider));
  }
  if (provider === "openai-compatible") {
    return settings.providers["openai-compatible"].local !== true;
  }
  return provider === "anthropic" || provider === "openai";
}

export function redactionEnabled(settings: AppSettings, provider: ProviderId): boolean {
  if (!isCloudProvider(settings, provider)) return false;
  return settings.providerRedaction[provider] !== false;
}

const onceAllowed = new Set<string>();

export function allowRedactionOnce(provider: ProviderId): void {
  onceAllowed.add(provider);
}

export function consumeRedactionOnce(provider: ProviderId): void {
  onceAllowed.delete(provider);
}

export function needsRedactionPreview(settings: AppSettings, provider: ProviderId): boolean {
  return (
    redactionEnabled(settings, provider) &&
    !settings.redactionAck[provider] &&
    !onceAllowed.has(provider)
  );
}

export function cloudProvidersInUse(settings: AppSettings): ProviderId[] {
  const used = new Set<ProviderId>();
  for (const task of Object.keys(settings.taskModels) as TaskKind[]) {
    const provider = settings.taskModels[task].provider;
    if (isCloudProvider(settings, provider)) used.add(provider);
  }
  return [...used];
}

export function redactForProvider(
  settings: AppSettings,
  provider: ProviderId,
  text: string,
  names: string[],
): RedactionResult {
  if (!redactionEnabled(settings, provider)) return { text, map: {}, nonce: "" };
  return redactPersonalDetails(text, names);
}

export function restoreForProvider<T>(result: T, map: Record<string, string>): T {
  if (Object.keys(map).length === 0) return result;
  return restoreValue(result, map);
}

export function namesFromStore(
  displayName: string | null | undefined,
  contacts: Array<{ name: string | null }>,
  cvText?: string | null,
): string[] {
  return knownNames(displayName, [
    ...contacts.map((contact) => contact.name),
    ...namesFromCv(cvText),
  ]);
}
