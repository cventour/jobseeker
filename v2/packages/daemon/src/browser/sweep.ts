import fs from "node:fs";
import type { BrowserContext } from "playwright";
import { normalizeId } from "@jobseeker/core";
import type { JobStore } from "../db/store.js";
import type { AppSettings } from "../settings.js";
import { adapterFor, MAX_PAGES_PER_SWEEP, type PageError, type SweptRole } from "./adapters.js";
import { installReadOnlyGuard } from "./guard.js";
import { assertSweepUrl, type HostPolicy } from "./hosts.js";

export interface SweepResult {
  stored: number;
  skipped: number;
  roles: SweptRole[];
  errors: PageError[];
}

export const BROWSER_INSTALL_MESSAGE =
  "Install a browser for job-board sweeps. JobSeeker uses Microsoft Edge on Windows and Google Chrome on macOS and Linux. It does not download Chromium.";

function existing(paths: string[]): string | undefined {
  return paths.find((candidate) => candidate && fs.existsSync(candidate));
}

export function systemBrowser(): {
  channel: "msedge" | "chrome";
  available: boolean;
  executablePath?: string;
  detail: string;
} {
  if (process.env.JOBSEEKER_CHROME && fs.existsSync(process.env.JOBSEEKER_CHROME)) {
    return {
      channel: process.platform === "win32" ? "msedge" : "chrome",
      available: true,
      executablePath: process.env.JOBSEEKER_CHROME,
      detail: "Using the browser path from JOBSEEKER_CHROME.",
    };
  }
  if (process.platform === "win32") {
    const edge = existing([
      "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
      "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
    ]);
    return {
      channel: "msedge",
      available: Boolean(edge),
      executablePath: edge,
      detail: edge ? "Microsoft Edge is available." : BROWSER_INSTALL_MESSAGE,
    };
  }
  if (process.platform === "darwin") {
    const chrome = existing(["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"]);
    return {
      channel: "chrome",
      available: Boolean(chrome),
      executablePath: chrome,
      detail: chrome ? "Google Chrome is available." : BROWSER_INSTALL_MESSAGE,
    };
  }
  const chrome = existing([
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
  ]);
  return {
    channel: "chrome",
    available: Boolean(chrome),
    executablePath: chrome,
    detail: chrome ? "Google Chrome is available." : BROWSER_INSTALL_MESSAGE,
  };
}

export async function openBrowserProfile(
  profileDir: string,
  headed: boolean,
): Promise<BrowserContext> {
  const browser = systemBrowser();
  if (!browser.available) throw new Error(BROWSER_INSTALL_MESSAGE);
  fs.mkdirSync(profileDir, { recursive: true, mode: 0o700 });
  // Loaded only when a sweep or sign-in window starts. A Playwright load failure
  // must not stop the daemon.
  const { chromium } = await import("playwright");
  return chromium.launchPersistentContext(profileDir, {
    headless: !headed,
    channel: browser.executablePath ? undefined : browser.channel,
    executablePath: browser.executablePath,
    acceptDownloads: false,
    serviceWorkers: "block",
    args: ["--disable-dev-shm-usage"],
  });
}

export function sweepTargets(settings: AppSettings): string[] {
  const urls = [...(settings.linkedinUrls ?? [])];
  if (urls.length === 0 && settings.jobSearchQuery.trim()) {
    const query = encodeURIComponent(settings.jobSearchQuery.trim());
    urls.push(`https://www.linkedin.com/jobs/search/?keywords=${query}`);
  }
  urls.push(...settings.careersUrls);
  return urls;
}

export async function sweepBoards(input: {
  store: JobStore;
  settings: AppSettings;
  profileDir: string;
  urls?: string[];
  policy?: HostPolicy;
  paceMs?: number;
  pageTimeoutMs?: number;
  sleep?: (ms: number) => Promise<void>;
}): Promise<SweepResult> {
  const urls = input.urls ?? sweepTargets(input.settings);
  if (urls.length === 0) return { stored: 0, skipped: 0, roles: [], errors: [] };
  const policy =
    process.env.JOBSEEKER_V2_TEST_ALLOW_PRIVATE_SWEEP === "1"
      ? { ...input.policy, allowPrivateHosts: true }
      : input.policy;
  const allowedHosts = new Set<string>();
  for (const url of urls) {
    const parsed = new URL(url);
    allowedHosts.add(parsed.hostname.toLowerCase());
    if (!policy?.allowPrivateHosts) {
      await assertSweepUrl(url, url, policy);
    }
  }
  const context = await openBrowserProfile(input.profileDir, false);
  await installReadOnlyGuard(context, allowedHosts);
  const page = context.pages()[0] ?? (await context.newPage());
  const roles: SweptRole[] = [];
  const errors: PageError[] = [];
  const pagesLeft = { count: MAX_PAGES_PER_SWEEP };
  try {
    for (const url of urls) {
      if (pagesLeft.count <= 0) break;
      try {
        const found = await adapterFor(url).read(page, url, {
          policy,
          paceMs: input.paceMs,
          pageTimeoutMs: input.pageTimeoutMs,
          sleep: input.sleep,
          pagesLeft,
          allowedHosts,
        });
        roles.push(...found.roles);
        errors.push(...found.errors);
        for (const role of found.roles) {
          try {
            allowedHosts.add(new URL(role.url).hostname.toLowerCase());
          } catch {
            // Role URLs that are not absolute are ignored by the guard.
          }
        }
      } catch (error) {
        errors.push({
          url,
          error: error instanceof Error ? error.message : "Sweep failed",
        });
      }
    }
  } finally {
    try {
      await context.close();
    } catch {
      // Closing a failed browser session must not crash the daemon.
    }
  }
  let stored = 0;
  let skipped = 0;
  for (const role of roles) {
    const id = normalizeId(`sweep_${role.url}`, "role");
    if (input.store.getRole(id)) {
      skipped += 1;
      continue;
    }
    input.store.upsertRole({
      id,
      company_name: role.company,
      title: role.title,
      location: role.location,
      job_url: role.url,
      source: role.source,
      description: role.description,
      status: "proposed",
      found_date: new Date().toISOString().slice(0, 10),
    });
    stored += 1;
  }
  return { stored, skipped, roles, errors };
}
