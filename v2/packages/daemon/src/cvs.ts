import type { JobStore } from "./db/store.js";
import type { RoleRow } from "./db/types.js";
import { loadSettings } from "./settings.js";

export function chooseCv(
  store: JobStore,
  role: RoleRow,
): { id: string | null; name: string; text: string; reason: string } {
  const variants = store.listCvVariants();
  if (role.cv_id) {
    const chosen = variants.find((variant) => variant.id === role.cv_id);
    if (chosen) {
      return {
        id: chosen.id,
        name: chosen.name,
        text: chosen.text,
        reason: role.cv_reason || "Chosen for this role",
      };
    }
  }
  const settings = loadSettings(store);
  const roleType = role.title.toLowerCase();
  const defaultId = Object.entries(settings.cvDefaults).find(([type]) =>
    roleType.includes(type.toLowerCase()),
  )?.[1];
  const preferred =
    variants.find((variant) => variant.id === defaultId) ??
    variants.find(
      (variant) => variant.role_type && roleType.includes(variant.role_type.trim().toLowerCase()),
    );
  if (preferred) {
    return {
      id: preferred.id,
      name: preferred.name,
      text: preferred.text,
      reason: `Default CV for roles matching ${preferred.role_type ?? "this type"}`,
    };
  }
  const fallback = variants.find((variant) => variant.is_fallback === 1) ?? variants[0];
  if (fallback) {
    return {
      id: fallback.id,
      name: fallback.name,
      text: fallback.text,
      reason: "Fallback CV",
    };
  }
  const profile = store.getProfile();
  return {
    id: null,
    name: profile.cv_filename || "Profile CV",
    text: profile.cv_text || "",
    reason: "Profile CV, because no CV library entry is set",
  };
}
