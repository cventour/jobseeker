import type { BrowserContext } from "playwright";
import { openBrowserProfile } from "./sweep.js";

let headed: BrowserContext | null = null;

export async function openSignInProfile(
  profileDir: string,
  url?: string,
): Promise<{ path: string }> {
  if (!headed) {
    headed = await openBrowserProfile(profileDir, true);
    headed.on("close", () => {
      headed = null;
    });
  }
  if (url) {
    const page = headed.pages()[0] ?? (await headed.newPage());
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 30000 });
  }
  return { path: profileDir };
}
