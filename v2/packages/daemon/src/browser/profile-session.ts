import type { BrowserContext } from "playwright";
import { openBrowserProfile } from "./sweep.js";

let headed: BrowserContext | null = null;

export async function openSignInProfile(profileDir: string): Promise<{ path: string }> {
  if (headed) {
    return { path: profileDir };
  }
  headed = await openBrowserProfile(profileDir, true);
  headed.on("close", () => {
    headed = null;
  });
  return { path: profileDir };
}
