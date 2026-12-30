import type { JobStore } from "./db/store.js";
import { zonedYmd } from "./dates.js";
import { loadSettings } from "./settings.js";

export function todayView(store: JobStore) {
  const settings = loadSettings(store);
  store.wakeDueSnoozes(zonedYmd(settings.timezone));
  const briefRaw = store.getSetting("lastBrief");
  const brief = briefRaw ? JSON.parse(briefRaw) : null;
  if (brief?.needsYou) {
    const kept: Array<{ kind?: string; relatedId?: string; title?: string }> = [];
    const droppedTitles = new Set<string>();
    for (const item of brief.needsYou as Array<{
      kind?: string;
      relatedId?: string;
      title?: string;
    }>) {
      if (!item.relatedId) {
        kept.push(item);
        continue;
      }
      if (item.kind === "role") {
        const role = store.getRole(item.relatedId);
        if (role?.status === "dismissed") {
          if (item.title) droppedTitles.add(item.title);
          continue;
        }
      }
      if (item.kind === "followup") {
        const approval = store.getApproval(item.relatedId);
        const linked = approval?.related_id ?? item.relatedId;
        const task =
          store.getTask(item.relatedId) ??
          store.listTasks().find((row) => row.related_id === linked || row.id === linked);
        if (task && task.status !== "open") {
          if (item.title) droppedTitles.add(item.title);
          continue;
        }
      }
      kept.push(item);
    }
    brief.needsYou = kept;
    if (brief.comingUp) {
      brief.comingUp = brief.comingUp.filter(
        (item: { title?: string }) => !droppedTitles.has(item.title ?? ""),
      );
    }
  }
  const run = store.latestRun();
  const receipt = run?.receipt_json ? JSON.parse(run.receipt_json) : null;
  const roles = store.listRoles();
  const featured = new Set(
    (brief?.needsYou ?? []).map((item: { relatedId?: string }) => item.relatedId).filter(Boolean),
  );
  return {
    profile: store.getProfile(),
    settings,
    brief,
    run,
    receipt,
    roles,
    otherRoles: roles.filter((role) => !featured.has(role.id)).slice(0, 2),
    pendingApprovals: store.listApprovals().filter((a) => a.status === "pending").length,
    snoozed: store.listTasks().filter((task) => task.status === "snoozed"),
    empty: Object.values(store.counts()).every((count) => count === 0),
  };
}

export function roleView(store: JobStore, id: string) {
  const role = store.getRole(id);
  if (!role) return null;
  return {
    role,
    fit: role.fit_json ? JSON.parse(role.fit_json) : null,
    profile: store.getProfile(),
  };
}
