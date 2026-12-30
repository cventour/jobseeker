import fs from "node:fs";
import { chromium, type BrowserContext } from "playwright";
import { normalizeId } from "@jobseeker/core";
import type { JobStore } from "../db/store.js";
import type { AppSettings } from "../settings.js";
import { adapterFor, type SweptRole } from "./adapters.js";

export interface SweepResult {
  stored: number;
  skipped: number;
  roles: SweptRole[];
}

function chromePath(): string | undefined {
  const candidates = [
    process.env.JOBSEEKER_CHROME,
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  ].filter((value): value is string => Boolean(value));
  return candidates.find((candidate) => fs.existsSync(candidate));
}

export async function openBrowserProfile(
  profileDir: string,
  headed: boolean,
): Promise<BrowserContext> {
  fs.mkdirSync(profileDir, { recursive: true, mode: 0o700 });
  const executablePath = chromePath();
  return chromium.launchPersistentContext(profileDir, {
    headless: !headed,
    executablePath,
    args: ["--disable-dev-shm-usage"],
  });
}

export function sweepTargets(settings: AppSettings): string[] {
  const urls = [...settings.careersUrls];
  if (settings.jobSearchQuery.trim()) {
    const query = encodeURIComponent(settings.jobSearchQuery.trim());
    urls.unshift(`https://www.linkedin.com/jobs/search/?keywords=${query}`);
  }
  return urls;
}

export async function sweepBoards(input: {
  store: JobStore;
  settings: AppSettings;
  profileDir: string;
  urls?: string[];
}): Promise<SweepResult> {
  const urls = input.urls ?? sweepTargets(input.settings);
  if (urls.length === 0) return { stored: 0, skipped: 0, roles: [] };
  const context = await openBrowserProfile(input.profileDir, false);
  const page = context.pages()[0] ?? (await context.newPage());
  const roles: SweptRole[] = [];
  try {
    for (const url of urls) {
      const found = await adapterFor(url).read(page, url);
      roles.push(...found);
    }
  } finally {
    await context.close();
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
  return { stored, skipped, roles };
}
