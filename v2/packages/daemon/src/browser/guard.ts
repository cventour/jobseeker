import type { BrowserContext, Page } from "playwright";

/**
 * Sweeps are read-only. LinkedIn needs JavaScript, so scripts stay enabled.
 * Every non-GET request is aborted, including form posts, fetch/XHR writes,
 * and beacons. No board on the allowlist needs a write during a sweep:
 * sign-in happens earlier in the headed profile, and job pages are read with GET.
 */
const WRITE_ALLOWLIST: string[] = [];

export async function installReadOnlyGuard(
  context: BrowserContext,
  allowedHosts: Set<string>,
): Promise<void> {
  await context.route("**/*", async (route) => {
    const request = route.request();
    const method = request.method().toUpperCase();
    const url = new URL(request.url());
    const host = url.hostname.toLowerCase();
    if (!allowedHosts.has(host)) {
      await route.abort("blockedbyclient");
      return;
    }
    if (method !== "GET" && method !== "HEAD" && !WRITE_ALLOWLIST.includes(url.href)) {
      await route.abort("blockedbyclient");
      return;
    }
    await route.continue();
  });
  context.on("page", (page) => {
    void guardPage(page, allowedHosts);
  });
  for (const page of context.pages()) await guardPage(page, allowedHosts);
}

async function guardPage(page: Page, allowedHosts: Set<string>): Promise<void> {
  page.on("download", (download) => {
    void download.cancel();
  });
  page.on("dialog", (dialog) => {
    void dialog.dismiss();
  });
  page.on("popup", (popup) => {
    void popup.close();
  });
  page.on("framenavigated", (frame) => {
    if (frame !== page.mainFrame()) return;
    try {
      const host = new URL(frame.url()).hostname.toLowerCase();
      if (host && !allowedHosts.has(host) && frame.url() !== "about:blank") {
        void page.goto("about:blank");
      }
    } catch {
      // Ignore blank or invalid URLs.
    }
  });
}
