import type { JobStore } from "./db/store.js";
import { loadSettings } from "./settings.js";

export function todayView(store: JobStore) {
  const settings = loadSettings(store);
  const briefRaw = store.getSetting("lastBrief");
  const brief = briefRaw ? JSON.parse(briefRaw) : null;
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
