import type { Page } from "playwright";

export interface SweptRole {
  title: string;
  company: string;
  location: string | null;
  url: string;
  source: string;
  description: string | null;
}

export interface BoardAdapter {
  id: string;
  label: string;
  matches(url: string): boolean;
  read(page: Page, url: string): Promise<SweptRole[]>;
}

async function readOnlyGoto(page: Page, url: string): Promise<void> {
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: 30000 });
}

export const linkedInJobsAdapter: BoardAdapter = {
  id: "linkedin-jobs",
  label: "LinkedIn Jobs",
  matches(url) {
    return /linkedin\.com\/jobs/i.test(url) || url.includes("linkedin-jobs");
  },
  async read(page, url) {
    await readOnlyGoto(page, url);
    const loginWall = await page.locator("input[name='session_key'], form.login__form").count();
    if (loginWall > 0) {
      throw new Error("Sign in to LinkedIn in the JobSeeker browser profile, then sweep again");
    }
    return page.$$eval("a[href*='/jobs/view/']", (links) => {
      const seen = new Set<string>();
      const roles: Array<{
        title: string;
        company: string;
        location: string | null;
        url: string;
        source: string;
        description: string | null;
      }> = [];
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
        roles.push({
          title,
          company,
          location,
          url: href,
          source: "linkedin-jobs",
          description: null,
        });
      }
      return roles;
    });
  },
};

export const careersAdapter: BoardAdapter = {
  id: "careers",
  label: "Careers page",
  matches() {
    return true;
  },
  async read(page, url) {
    await readOnlyGoto(page, url);
    const listing = await page.$$eval("a[href]", (links) =>
      links
        .map((link) => ({
          title: (link.textContent ?? "").trim(),
          url: (link as unknown as { href: string }).href,
        }))
        .filter(
          (item) =>
            item.title.length > 2 &&
            /job|career|position|opening|role|architect|engineer/i.test(
              `${item.title} ${item.url}`,
            ),
        ),
    );
    const roles: SweptRole[] = [];
    for (const item of listing.slice(0, 12)) {
      await readOnlyGoto(page, item.url);
      const heading = (await page.locator("h1").first().textContent())?.trim() || item.title;
      const description = ((await page.locator("main, article, body").first().textContent()) ?? "")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 4000);
      const company =
        (await page.locator("[data-company]").first().textContent())?.trim() ||
        new URL(url).hostname;
      roles.push({
        title: heading,
        company,
        location: (await page.locator("[data-location]").first().textContent())?.trim() || null,
        url: item.url,
        source: "careers",
        description,
      });
    }
    return roles;
  },
};

export function adapterFor(url: string): BoardAdapter {
  return linkedInJobsAdapter.matches(url) ? linkedInJobsAdapter : careersAdapter;
}
