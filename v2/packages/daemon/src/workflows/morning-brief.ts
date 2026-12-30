import { MorningBriefResultSchema, type DataCategory, type MorningBriefResult } from "@jobseeker/core";
import { newId } from "@jobseeker/core";
import type { JobStore } from "../db/store.js";
import { nowIso } from "../db/sqlite.js";
import { audit, auditModelCall } from "../audit/log.js";
import type { ProviderRegistry } from "../providers/registry.js";
import type { AppSettings } from "../settings.js";
import { defaultConnectors } from "../connectors/types.js";

const CATEGORIES: DataCategory[] = ["task", "role", "application", "conversation", "calendar"];

export async function runMorningBrief(
  store: JobStore,
  registry: ProviderRegistry,
  settings: AppSettings,
): Promise<MorningBriefResult> {
  const runId = newId("run");
  store.insertRun({
    id: runId,
    started_at: nowIso(),
    finished_at: null,
    status: "running",
    receipt_json: null,
  });

  const snapshot = {
    tasks: store.listTasks().filter((t) => t.status === "open"),
    roles: store.listRoles().slice(0, 8),
    applications: store.listApplications().slice(0, 8),
    approvals: store.listApprovals().filter((a) => a.status === "pending"),
  };

  const { provider, model } = await registry.resolve("morningBrief");
  auditModelCall(store, provider.id, model, CATEGORIES, "morningBrief");
  const result = await provider.completeStructured({
    system:
      "You write a short morning brief for a job seeker. Never send or apply. Return JSON only.",
    user: JSON.stringify(snapshot),
    model,
    dataCategories: CATEGORIES,
    schema: MorningBriefResultSchema,
    schemaName: "morningBrief",
  });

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
  store.updateRun(runId, {
    finished_at: nowIso(),
    status: "ok",
    receipt_json: JSON.stringify(receipt),
  });
  store.setSetting("lastBrief", JSON.stringify(result));
  audit(store, "run", "Morning brief completed (read-only)", {
    provider: provider.id,
    model,
    dataCategories: CATEGORIES,
  });
  return result;
}
