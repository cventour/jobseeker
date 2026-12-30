import type { JobStore } from "./db/store.js";
import { loadSettings } from "./settings.js";

export function todayView(store: JobStore) {
  const settings = loadSettings(store);
  const briefRaw = store.getSetting("lastBrief");
  const brief = briefRaw ? JSON.parse(briefRaw) : null;
  const run = store.latestRun();
  const receipt = run?.receipt_json ? JSON.parse(run.receipt_json) : null;
  const roles = store.listRoles().slice(0, 4);
  return {
    profile: store.getProfile(),
    settings,
    brief,
    run,
    receipt,
    otherRoles: roles.filter((r) => r.id !== "role_northwind_psa").slice(0, 2),
    pendingApprovals: store.listApprovals().filter((a) => a.status === "pending").length,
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
