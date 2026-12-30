import type { DataCategory, ProviderId } from "@jobseeker/core";
import type { JobStore } from "../db/store.js";
import { nowIso } from "../db/sqlite.js";

export function audit(
  store: JobStore,
  type: string,
  detail: string,
  extra?: {
    provider?: ProviderId | string;
    model?: string;
    dataCategories?: DataCategory[];
    meta?: unknown;
  },
): void {
  store.appendAudit({
    at: nowIso(),
    type,
    detail,
    provider: extra?.provider ?? null,
    model: extra?.model ?? null,
    data_categories: extra?.dataCategories ? JSON.stringify(extra.dataCategories) : null,
    meta_json: extra?.meta ? JSON.stringify(extra.meta) : null,
  });
}

export function auditModelCall(
  store: JobStore,
  provider: string,
  model: string,
  dataCategories: DataCategory[],
  task: string,
): void {
  audit(store, "model-call", `${task} via ${provider}/${model}`, {
    provider,
    model,
    dataCategories,
    meta: { task },
  });
}
