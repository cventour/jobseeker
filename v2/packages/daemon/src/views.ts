import type { JobStore } from "./db/store.js";
import { zonedYmd } from "./dates.js";
import { loadSettings } from "./settings.js";

function restoreStrippedFollowups(store: JobStore): void {
  const briefRaw = store.getSetting("lastBrief");
  if (!briefRaw) return;
  let brief: {
    needsYou?: Array<Record<string, unknown>>;
    comingUp?: Array<{ when?: string; title?: string }>;
  };
  try {
    brief = JSON.parse(briefRaw) as typeof brief;
  } catch {
    return;
  }
  const needsYou = brief.needsYou ?? [];
  const present = new Set(
    needsYou.map((item) => item.relatedId).filter((id): id is string => typeof id === "string"),
  );
  let changed = false;
  for (const task of store.listTasks()) {
    if (task.type !== "followup") continue;
    if (task.status !== "open" && task.status !== "snoozed") continue;
    const approval = store
      .listApprovals()
      .find(
        (row) =>
          (row.status === "pending" || row.status === "edited") &&
          row.kind === "message" &&
          (row.related_id === task.related_id || row.related_id === task.id || row.id === task.id),
      );
    if (!approval || present.has(approval.id)) continue;
    const title = task.who ? `Follow up with ${task.who}` : (task.detail ?? "Follow up");
    needsYou.push({
      id: `need_${task.id}`,
      title,
      detail: task.detail ?? approval.summary ?? title,
      kind: "followup",
      priority: "high",
      actionLabel: "Review Draft",
      relatedId: approval.id,
    });
    const comingUp = brief.comingUp ?? [];
    if (!comingUp.some((item) => item.title === title)) {
      comingUp.push({ when: "Today", title });
      brief.comingUp = comingUp;
    }
    present.add(approval.id);
    changed = true;
  }
  if (!changed) return;
  brief.needsYou = needsYou;
  store.setSetting("lastBrief", JSON.stringify(brief));
}

const STRIPPED_FOLLOWUP_MIGRATION = "1";

function migrateStrippedFollowups(store: JobStore): void {
  if (store.getSetting("migration:strippedFollowups") === STRIPPED_FOLLOWUP_MIGRATION) return;
  restoreStrippedFollowups(store);
  store.setSetting("migration:strippedFollowups", STRIPPED_FOLLOWUP_MIGRATION);
}

export function todayView(store: JobStore) {
  const settings = loadSettings(store);
  store.wakeDueSnoozes(zonedYmd(settings.timezone));
  migrateStrippedFollowups(store);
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
    dailyRun: store.getSetting("lastDailyRun")
      ? JSON.parse(store.getSetting("lastDailyRun") as string)
      : null,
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
