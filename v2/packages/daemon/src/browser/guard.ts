import type { BrowserContext, Page, Route } from "playwright";

/**
 * Sweeps are read-only. LinkedIn needs JavaScript, so scripts stay enabled.
 * Every non-GET request is aborted, including form posts, fetch/XHR writes,
 * and beacons. No board on the allowlist needs a write during a sweep:
 * sign-in happens earlier in the headed profile, and job pages are read with GET.
 * Service workers are blocked on the persistent context so they cannot bypass
 * this route. Playwright does not route WebSockets; chat checks still never
 * open a thread, which is what would mark a conversation read.
 */
const WRITE_ALLOWLIST: string[] = [];

async function ignore(work: () => Promise<unknown>): Promise<void> {
  try {
    await work();
  } catch {
    // A closed page or a failed reset must not become an unhandled rejection.
  }
}

export async function installReadOnlyGuard(
  context: BrowserContext,
  allowedHosts: Set<string>,
): Promise<void> {
  await context.route("**/*", async (route: Route) => {
    try {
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
    } catch {
      await ignore(() => route.abort("failed"));
    }
  });
  context.on("page", (page) => {
    void ignore(() => guardPage(page, allowedHosts));
  });
  for (const page of context.pages()) await guardPage(page, allowedHosts);
}

async function guardPage(page: Page, allowedHosts: Set<string>): Promise<void> {
  page.on("download", (download) => {
    void ignore(() => download.cancel());
  });
  page.on("dialog", (dialog) => {
    void ignore(() => dialog.dismiss());
  });
  page.on("popup", (popup) => {
    void ignore(() => popup.close());
  });
  page.on("framenavigated", (frame) => {
    if (frame !== page.mainFrame()) return;
    void ignore(async () => {
      const current = frame.url();
      if (!current || current === "about:blank") return;
      let host = "";
      try {
        host = new URL(current).hostname.toLowerCase();
      } catch {
        return;
      }
      if (host && !allowedHosts.has(host)) {
        await page.goto("about:blank", { timeout: 2000 });
      }
    });
  });
}
