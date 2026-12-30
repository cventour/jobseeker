import type { ProviderId, TaskKind } from "@jobseeker/core";
import type { JobStore } from "../db/store.js";
import { chooseCv } from "../cvs.js";
import type { AppSettings } from "../settings.js";
import {
  namesFromStore,
  needsRedactionPreview,
  redactForProvider,
  REDACTION_NOTICE,
} from "./cloud-redact.js";
import { humanizePlaceholders, placeholderCounts } from "./redact.js";

export function previewCallText(store: JobStore, task: TaskKind, roleId?: string): string {
  const profile = store.getProfile();
  if (task === "cvFit" || task === "draft") {
    const role = roleId ? store.getRole(roleId) : store.listRoles()[0];
    const cv = role ? chooseCv(store, role) : null;
    return [
      `Role: ${role?.title ?? "Role"} at ${role?.company_name ?? "Company"}`,
      `Description: ${role?.description ?? role?.rationale ?? ""}`,
      `CV (${cv?.name ?? "CV"}): ${cv?.text || profile.cv_text || ""}`,
      profile.display_name ?? "",
    ].join("\n");
  }
  return [
    profile.display_name ?? "",
    profile.cv_text ?? "",
    ...store.listContacts().map((contact) => `${contact.name ?? ""} ${contact.email ?? ""}`),
  ].join("\n");
}

export function buildRedactionPreview(
  store: JobStore,
  settings: AppSettings,
  provider: ProviderId,
  task: TaskKind,
  roleId?: string,
) {
  const original = previewCallText(store, task, roleId) || "No profile text yet.";
  const redacted = redactForProvider(
    settings,
    provider,
    original,
    namesFromStore(
      store.getProfile().display_name,
      store.listContacts(),
      store.getProfile().cv_text,
    ),
  );
  return {
    notice: REDACTION_NOTICE,
    provider,
    task,
    required: needsRedactionPreview(settings, provider),
    original,
    outbound: redacted.text,
    display: humanizePlaceholders(redacted.text, redacted.map),
    counts: placeholderCounts(redacted.map),
  };
}
