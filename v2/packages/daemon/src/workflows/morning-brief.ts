import {
  MorningBriefResultSchema,
  type DataCategory,
  type MorningBriefResult,
} from "@jobseeker/core";
import { newId } from "@jobseeker/core";
import type { JobStore } from "../db/store.js";
import { nowIso } from "../db/sqlite.js";
import { audit, auditModelCall } from "../audit/log.js";
import type { ProviderRegistry } from "../providers/registry.js";
import type { AppSettings } from "../settings.js";
import { defaultConnectors } from "../connectors/types.js";
import {
  namesFromStore,
  consumeRedactionOnce,
  needsRedactionPreview,
  redactForProvider,
  restoreForProvider,
} from "../providers/cloud-redact.js";
import { conflict } from "../http-error.js";

const CATEGORIES: DataCategory[] = ["task", "role", "application", "conversation", "calendar"];

export async function runMorningBrief(
  store: JobStore,
  registry: ProviderRegistry,
  settings: AppSettings,
  options?: { recordRun?: boolean },
): Promise<MorningBriefResult> {
  const recordRun = options?.recordRun !== false;
  const runId = newId("run");
  if (recordRun) {
    store.insertRun({
      id: runId,
      started_at: nowIso(),
      finished_at: null,
      status: "running",
      receipt_json: null,
    });
  }

  const snapshot = {
    tasks: store.listTasks().filter((t) => t.status === "open"),
    roles: store.listRoles().slice(0, 8),
    applications: store.listApplications().slice(0, 8),
    approvals: store.listApprovals().filter((a) => a.status === "pending"),
    conversations: store
      .listConversations()
      .filter((conversation) => {
        if (conversation.channel === "linkedin" || conversation.channel === "whatsapp") {
          return Boolean(conversation.contact_id);
        }
        return true;
      })
      .slice(0, 8)
      .map((conversation) => ({
        channel: conversation.channel,
        subject: conversation.subject,
        unread: conversation.unread,
      })),
  };

  let result: MorningBriefResult;
  let providerId = "unknown";
  let model = "unknown";
  try {
    const resolved = await registry.resolve("morningBrief");
    providerId = resolved.provider.id;
    model = resolved.model;
    auditModelCall(store, providerId, model, CATEGORIES, "morningBrief");
    const settingsNow = settings;
    if (needsRedactionPreview(settingsNow, resolved.provider.id)) {
      throw conflict("Review the redaction preview before the first cloud call for this provider");
    }
    consumeRedactionOnce(resolved.provider.id);
    const redacted = redactForProvider(
      settingsNow,
      resolved.provider.id,
      JSON.stringify(snapshot),
      namesFromStore(
        store.getProfile().display_name,
        store.listContacts(),
        store.getProfile().cv_text,
      ),
    );
    result = restoreForProvider(
      await resolved.provider.completeStructured({
        system:
          "You write a short morning brief for a job seeker. Never send or apply. Return JSON only.",
        user: redacted.text,
        model,
        dataCategories: CATEGORIES,
        schema: MorningBriefResultSchema,
        schemaName: "morningBrief",
      }),
      redacted.map,
    );
  } catch (error) {
    if (recordRun) store.updateRun(runId, { finished_at: nowIso(), status: "failed" });
    throw error;
  }

  const connectors = await Promise.all(defaultConnectors().map((c) => c.status()));
  const receipt = {
    channels: connectors.map((c) => ({
      id: c.id,
      label: c.label,
      detail: c.stubbed ? "stubbed in Phase 1" : c.detail,
    })),
    sent: 0,
    timezone: settings.timezone,
    brief: result,
  };
  if (recordRun) {
    store.updateRun(runId, {
      finished_at: nowIso(),
      status: "ok",
      receipt_json: JSON.stringify(receipt),
    });
  }
  store.setSetting("lastBrief", JSON.stringify(result));
  audit(store, "run", "Morning brief completed (read-only)", {
    provider: providerId,
    model,
    dataCategories: CATEGORIES,
  });
  return result;
}
