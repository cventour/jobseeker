export function canPickFolder(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export async function pickFolder(): Promise<string | null> {
  if (!canPickFolder()) {
    throw new Error("Folder picker is available in the desktop app.");
  }
  const { open } = await import("@tauri-apps/plugin-dialog");
  const selected = await open({ directory: true, multiple: false });
  if (selected == null) return null;
  if (typeof selected !== "string") {
    throw new Error("Choose a single folder.");
  }
  return selected;
}
