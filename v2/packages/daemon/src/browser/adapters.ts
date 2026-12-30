import type { Page, Response } from "playwright";
import { assertSweepUrl, type HostPolicy } from "./hosts.js";
import { backoffMs, paceHost } from "./pace.js";

export const PAGE_TIMEOUT_MS = 8000;
export const MAX_PAGES_PER_SWEEP = 24;

export interface SweptRole {
  title: string;
  company: string;
  location: string | null;
  url: string;
  source: string;
  description: string | null;
}

export interface PageError {
  url: string;
  error: string;
}

export interface AdapterResult {
  roles: SweptRole[];
  errors: PageError[];
}

export interface ReadOptions {
  policy?: HostPolicy;
  paceMs?: number;
  pageTimeoutMs?: number;
  sleep?: (ms: number) => Promise<void>;
  pagesLeft: { count: number };
  allowedHosts: Set<string>;
}

export interface GotoClock {
  pageTimeoutMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

export interface BoardAdapter {
  id: string;
  label: string;
  matches(url: string): boolean;
  read(page: Page, url: string, options: ReadOptions): Promise<AdapterResult>;
}

async function attrOrNull(page: Page, selector: string, name: string): Promise<string | null> {
  const locator = page.locator(selector).first();
  if ((await locator.count()) === 0) return null;
  try {
    const value = (await locator.getAttribute(name, { timeout: 1000 }))?.trim();
    return value || null;
  } catch {
    return null;
  }
}

function siteName(sourceUrl: string): string {
  try {
    return new URL(sourceUrl).hostname.replace(/^www\./, "") || "unknown";
  } catch {
    return "unknown";
  }
}

async function textOrNull(page: Page, selector: string): Promise<string | null> {
  const locator = page.locator(selector).first();
  if ((await locator.count()) === 0) return null;
  const text = (await locator.textContent({ timeout: 1000 }))?.trim();
  return text || null;
}

export async function readOnlyGoto(
  page: Page,
  url: string,
  paceMs: number | undefined,
  clock: GotoClock = {},
): Promise<Response | null> {
  await paceHost(new URL(url).hostname, {
    delayMs: paceMs ?? undefined,
    sleep: clock.sleep,
  });
  const timeout = clock.pageTimeoutMs ?? PAGE_TIMEOUT_MS;
  const sleep =
    clock.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  let lastError: unknown;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const response = await page.goto(url, {
        waitUntil: "domcontentloaded",
        timeout,
      });
      const status = response?.status() ?? 0;
      if (status === 429 || status === 503) {
        await sleep(backoffMs(attempt));
        continue;
      }
      return response;
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError instanceof Error ? lastError : new Error(`Could not read ${url}`);
}

async function extractJob(
  page: Page,
  fallbackTitle: string,
  sourceUrl: string,
): Promise<SweptRole> {
  const jsonLd = await page.$$eval("script[type='application/ld+json']", (scripts) =>
    scripts.map((script) => script.textContent ?? ""),
  );
  let posting: Record<string, unknown> | null = null;
  for (const raw of jsonLd) {
    try {
      const parsed = JSON.parse(raw) as unknown;
      const items = Array.isArray(parsed) ? parsed : [parsed];
      for (const item of items) {
        if (
          item &&
          typeof item === "object" &&
          (item as { "@type"?: string })["@type"] === "JobPosting"
        ) {
          posting = item as Record<string, unknown>;
        }
      }
    } catch {
      // Ignore invalid JSON-LD and fall through to other signals.
    }
  }
  const org = posting?.hiringOrganization;
  const orgName =
    org && typeof org === "object" ? String((org as { name?: string }).name ?? "") : "";
  const place = posting?.jobLocation;
  const placeName =
    place && typeof place === "object"
      ? String(
          (place as { address?: { addressLocality?: string } }).address?.addressLocality ??
            (place as { name?: string }).name ??
            "",
        )
      : "";
  const microTitle = await attrOrNull(page, "[itemprop='title']", "content");
  const microCompany =
    (await textOrNull(page, "[itemprop='hiringOrganization'] [itemprop='name']")) ||
    (await attrOrNull(page, "[itemprop='hiringOrganization']", "content"));
  const microLocation =
    (await textOrNull(page, "[itemprop='jobLocation'] [itemprop='addressLocality']")) ||
    (await textOrNull(page, "[itemprop='jobLocation']"));
  const title =
    (typeof posting?.title === "string" && posting.title) ||
    microTitle ||
    (await textOrNull(page, "[itemprop='title']")) ||
    (await attrOrNull(page, "meta[property='og:title']", "content")) ||
    (await attrOrNull(page, "meta[name='title']", "content")) ||
    (await textOrNull(page, "h1")) ||
    fallbackTitle ||
    "unknown";
  const company =
    orgName ||
    microCompany ||
    (await attrOrNull(page, "meta[property='og:site_name']", "content")) ||
    (await textOrNull(page, "[data-company], .company, .employer")) ||
    siteName(sourceUrl);
  const location =
    placeName ||
    microLocation ||
    (await textOrNull(page, "[data-location], .location, .job-location")) ||
    "unknown";
  const description = (
    (typeof posting?.description === "string" && posting.description) ||
    (await textOrNull(page, "main, article")) ||
    ""
  )
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 4000);
  return {
    title: title.trim(),
    company: company.trim(),
    location: location?.trim() || null,
    url: page.url(),
    source: "careers",
    description: description || null,
  };
}

export const linkedInJobsAdapter: BoardAdapter = {
  id: "linkedin-jobs",
  label: "LinkedIn Jobs",
  matches(url) {
    return /linkedin\.com\/jobs/i.test(url) || url.includes("linkedin-jobs");
  },
  async read(page, url, options) {
    await readOnlyGoto(page, url, options.paceMs, options);
    options.pagesLeft.count -= 1;
    const loginWall = await page.locator("input[name='session_key'], form.login__form").count();
    if (loginWall > 0) {
      throw new Error("Sign in to LinkedIn in the JobSeeker browser profile, then sweep again");
    }
    const roles = await page.$$eval("a[href*='/jobs/view/']", (links) => {
      const seen = new Set<string>();
      const found: SweptRole[] = [];
      for (const link of links) {
        const href = (link as unknown as { href: string }).href;
        const title = (link.textContent ?? "").trim();
        if (!href || !title || seen.has(href)) continue;
        seen.add(href);
        const card = link.closest("li, article, div");
        const company =
          card?.querySelector(".company, [data-company]")?.textContent?.trim() || "Unknown company";
        const location =
          card?.querySelector(".location, [data-location]")?.textContent?.trim() || null;
        found.push({
          title,
          company,
          location,
          url: href,
          source: "linkedin-jobs",
          description: null,
        });
      }
      return found;
    });
    return { roles, errors: [] };
  },
};

export const careersAdapter: BoardAdapter = {
  id: "careers",
  label: "Careers page",
  matches() {
    return true;
  },
  async read(page, url, options) {
    const roles: SweptRole[] = [];
    const errors: PageError[] = [];
    await readOnlyGoto(page, url, options.paceMs, options);
    options.pagesLeft.count -= 1;
    const listing = await page.$$eval("a[href]", (links) =>
      links
        .map((link) => ({
          title: (link.textContent ?? "").trim(),
          url: (link as unknown as { href: string }).href,
        }))
        .filter((item) => {
          if (item.title.length < 3) return false;
          if (/^(home|about|contact|privacy|login|sign in)$/i.test(item.title)) return false;
          return /\/(jobs?|careers?|positions?|openings?|roles?)\b/i.test(item.url);
        }),
    );
    for (const item of listing) {
      if (options.pagesLeft.count <= 0) break;
      try {
        const safe = await assertSweepUrl(item.url, url, options.policy);
        options.allowedHosts.add(safe.hostname.toLowerCase());
        await readOnlyGoto(page, item.url, options.paceMs, options);
        options.pagesLeft.count -= 1;
        roles.push(await extractJob(page, item.title, url));
      } catch (error) {
        errors.push({
          url: item.url,
          error: error instanceof Error ? error.message : "Could not read job page",
        });
      }
    }
    return { roles, errors };
  },
};

export function adapterFor(url: string): BoardAdapter {
  return linkedInJobsAdapter.matches(url) ? linkedInJobsAdapter : careersAdapter;
}
