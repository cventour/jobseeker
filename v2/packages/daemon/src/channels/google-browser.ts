import { normalizeId } from "@jobseeker/core";
import type { JobStore } from "../db/store.js";
import { installReadOnlyGuard } from "../browser/guard.js";
import { paceHost } from "../browser/pace.js";
import { openBrowserProfile } from "../browser/sweep.js";
import { isJobRelated, parseMailbox } from "../connectors/classify.js";
import type { PageSnapshot } from "./check.js";

export const GOOGLE_BROWSER_URLS = {
  gmail: "https://mail.google.com/mail/u/0/#inbox",
  calendar: "https://calendar.google.com/calendar/u/0/r/agenda",
} as const;

export const GOOGLE_SIGN_IN_MESSAGE = "Sign in to Google in the JobSeeker browser";

export interface GoogleBrowserResult {
  channel: "gmail" | "calendar";
  status: "ok" | "skipped" | "login" | "failed";
  stored: number;
  skipped: number;
  detail: string;
}

export interface GmailInboxRow {
  id: string;
  from: string;
  email: string | null;
  subject: string;
  snippet: string;
  unread: boolean;
}

export interface CalendarAgendaRow {
  id: string;
  title: string;
  when: string | null;
}

function stripNoise(html: string): string {
  return html.replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ");
}

function textOf(html: string): string {
  return html
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/\s+/g, " ")
    .trim();
}

function attr(tag: string, name: string): string {
  const match = new RegExp(`${name}="([^"]*)"`, "i").exec(tag);
  return match?.[1]?.trim() ?? "";
}

export function isGoogleSignIn(url: string, html: string): boolean {
  try {
    const host = new URL(url).hostname.toLowerCase();
    if (host === "accounts.google.com" || host.endsWith(".accounts.google.com")) return true;
  } catch {
    // Fall through to the page text.
  }
  const text = textOf(stripNoise(html));
  return /sign in/i.test(text) && /google/i.test(text) && /email or phone|identifier/i.test(html);
}

export function isGmailMessageUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    if (parsed.hostname.toLowerCase() !== "mail.google.com") return false;
    return /#(?:inbox|all|sent|starred|snoozed|imp|spam|trash)\/.+/i.test(parsed.hash);
  } catch {
    return false;
  }
}

export function isCalendarEditUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    if (!parsed.hostname.toLowerCase().endsWith("calendar.google.com")) return false;
    return /\/r\/eventedit\b/i.test(parsed.pathname);
  } catch {
    return false;
  }
}

export function parseGmailInbox(
  html: string,
  url: string,
): { state: "ok" | "login" | "layout"; rows: GmailInboxRow[]; detail: string } {
  if (isGoogleSignIn(url, html)) {
    return { state: "login", rows: [], detail: GOOGLE_SIGN_IN_MESSAGE };
  }
  const clean = stripNoise(html);
  const rows: GmailInboxRow[] = [];
  const rowRe = /<tr\b([^>]*\bclass="[^"]*\bzA\b[^"]*"[^>]*)>([\s\S]*?)<\/tr>/gi;
  let match: RegExpExecArray | null;
  while ((match = rowRe.exec(clean))) {
    const open = match[1] ?? "";
    const body = match[2] ?? "";
    const senderTag = /<span\b[^>]*\bemail="[^"]*"[^>]*>/i.exec(body)?.[0] ?? "";
    const email = attr(senderTag, "email") || null;
    const name = attr(senderTag, "name") || textOf(senderTag) || email || "";
    const subject = textOf(
      /<span\b[^>]*\bclass="[^"]*\bbog\b[^"]*"[^>]*>([\s\S]*?)<\/span>/i.exec(body)?.[1] ?? "",
    );
    const snippet = textOf(
      /<span\b[^>]*\bclass="[^"]*\by2\b[^"]*"[^>]*>([\s\S]*?)<\/span>/i.exec(body)?.[1] ?? "",
    ).replace(/^-\s*/, "");
    const id =
      attr(open, "data-legacy-thread-id") || attr(open, "id") || `${email ?? name}:${subject}`;
    if (!name && !subject) continue;
    rows.push({
      id,
      from: name || email || "unknown",
      email,
      subject: subject || "(no subject)",
      snippet,
      unread: /\bzE\b/.test(open),
    });
  }
  if (rows.length === 0) {
    return {
      state: "layout",
      rows: [],
      detail: "Gmail opened, but the inbox list could not be read.",
    };
  }
  return {
    state: "ok",
    rows,
    detail: `${rows.length} inbox rows read. Messages were not opened.`,
  };
}

export function parseCalendarAgenda(
  html: string,
  url: string,
): { state: "ok" | "login" | "layout"; rows: CalendarAgendaRow[]; detail: string } {
  if (isGoogleSignIn(url, html)) {
    return { state: "login", rows: [], detail: GOOGLE_SIGN_IN_MESSAGE };
  }
  const clean = stripNoise(html);
  const rows: CalendarAgendaRow[] = [];
  const chipRe = /<[^>]*\bdata-eventid="([^"]+)"[^>]*>([\s\S]*?)<\/[^>]+>/gi;
  let match: RegExpExecArray | null;
  while ((match = chipRe.exec(clean))) {
    const id = match[1] ?? "";
    const block = match[0] ?? "";
    const title =
      attr(block, "data-event-title") ||
      textOf(/<span\b[^>]*\bdata-event-title="[^"]*"[^>]*>/i.test(block) ? "" : (match[2] ?? ""));
    const when = attr(block, "data-event-time") || null;
    if (!id || !title) continue;
    rows.push({ id, title, when });
  }
  if (rows.length === 0) {
    return {
      state: "layout",
      rows: [],
      detail: "Calendar opened, but the agenda could not be read.",
    };
  }
  return {
    state: "ok",
    rows,
    detail: `${rows.length} agenda events read. No event was opened or edited.`,
  };
}

async function readGooglePage(
  profileDir: string,
  url: string,
  allowedHosts: string[],
  forbidden: (url: string) => boolean,
): Promise<PageSnapshot> {
  if (forbidden(url)) throw new Error("Google browser checks only open the inbox or agenda.");
  const context = await openBrowserProfile(profileDir, false);
  try {
    await installReadOnlyGuard(context, new Set(allowedHosts));
    await paceHost(new URL(url).hostname);
    const page = context.pages()[0] ?? (await context.newPage());
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 30000 });
    if (forbidden(page.url())) {
      await page.goto(url, { waitUntil: "domcontentloaded", timeout: 30000 });
    }
    return { url: page.url(), html: await page.content() };
  } finally {
    await context.close();
  }
}

function storeGmailRow(store: JobStore, row: GmailInboxRow): boolean {
  const text = `${row.subject}\n${row.snippet}`;
  if (!isJobRelated(text)) return false;
  const mailbox = parseMailbox(row.email ? `${row.from} <${row.email}>` : row.from);
  let contactId: string | null = null;
  if (mailbox.email) {
    const existing = store
      .listContacts()
      .find((contact) => contact.email?.toLowerCase() === mailbox.email?.toLowerCase());
    const contact = store.upsertContact({
      id: existing?.id,
      email: mailbox.email,
      name: existing?.name ?? mailbox.name ?? row.from,
    });
    contactId = contact.id;
  }
  const conversationId = normalizeId(`gmail_${row.id}`, "conv");
  const sentAt = new Date().toISOString();
  store.upsertConversation({
    id: conversationId,
    channel: "gmail",
    subject: row.subject,
    contact_id: contactId,
    thread_key: row.id,
    last_message_at: sentAt,
    unread: row.unread ? 1 : 0,
  });
  store.upsertMessage({
    id: normalizeId(`gmail_${row.id}`, "msg"),
    conversation_id: conversationId,
    sent_at: sentAt,
    direction: "inbound",
    from_addr: mailbox.email,
    body: row.snippet || row.subject,
    summary: row.snippet || row.subject,
  });
  return true;
}

function storeCalendarRow(store: JobStore, row: CalendarAgendaRow): boolean {
  if (!isJobRelated(row.title)) return false;
  const conversationId = normalizeId(`cal_${row.id}`, "conv");
  store.upsertConversation({
    id: conversationId,
    channel: "calendar",
    subject: row.title,
    contact_id: null,
    thread_key: row.id,
    last_message_at: row.when,
    unread: 0,
  });
  store.upsertTask({
    id: normalizeId(`cal_${row.id}`, "task"),
    due_date: row.when?.slice(0, 10) ?? null,
    type: "interview",
    who: null,
    related_id: conversationId,
    status: "open",
    detail: row.title,
  });
  return true;
}

export async function checkGmailBrowser(input: {
  store: JobStore;
  profileDir: string;
  page?: PageSnapshot;
}): Promise<GoogleBrowserResult> {
  try {
    if (!input.page && process.env.VITEST) {
      return {
        channel: "gmail",
        status: "skipped",
        stored: 0,
        skipped: 0,
        detail: "Live Gmail checks are skipped in tests.",
      };
    }
    const page =
      input.page ??
      (await readGooglePage(
        input.profileDir,
        GOOGLE_BROWSER_URLS.gmail,
        ["mail.google.com", "accounts.google.com"],
        isGmailMessageUrl,
      ));
    const parsed = parseGmailInbox(page.html, page.url);
    if (parsed.state !== "ok") {
      return {
        channel: "gmail",
        status: parsed.state === "login" ? "login" : "failed",
        stored: 0,
        skipped: 0,
        detail: parsed.detail,
      };
    }
    let stored = 0;
    let skipped = 0;
    for (const row of parsed.rows) {
      if (storeGmailRow(input.store, row)) stored += 1;
      else skipped += 1;
    }
    input.store.setSetting("gmailLastSync", new Date().toISOString());
    return { channel: "gmail", status: "ok", stored, skipped, detail: parsed.detail };
  } catch (error) {
    return {
      channel: "gmail",
      status: "failed",
      stored: 0,
      skipped: 0,
      detail: error instanceof Error ? error.message : "Gmail browser check failed",
    };
  }
}

export async function checkCalendarBrowser(input: {
  store: JobStore;
  profileDir: string;
  page?: PageSnapshot;
}): Promise<GoogleBrowserResult> {
  try {
    if (!input.page && process.env.VITEST) {
      return {
        channel: "calendar",
        status: "skipped",
        stored: 0,
        skipped: 0,
        detail: "Live Calendar checks are skipped in tests.",
      };
    }
    const page =
      input.page ??
      (await readGooglePage(
        input.profileDir,
        GOOGLE_BROWSER_URLS.calendar,
        ["calendar.google.com", "accounts.google.com"],
        isCalendarEditUrl,
      ));
    const parsed = parseCalendarAgenda(page.html, page.url);
    if (parsed.state !== "ok") {
      return {
        channel: "calendar",
        status: parsed.state === "login" ? "login" : "failed",
        stored: 0,
        skipped: 0,
        detail: parsed.detail,
      };
    }
    let stored = 0;
    let skipped = 0;
    for (const row of parsed.rows) {
      if (storeCalendarRow(input.store, row)) stored += 1;
      else skipped += 1;
    }
    input.store.setSetting("calendarLastSync", new Date().toISOString());
    return { channel: "calendar", status: "ok", stored, skipped, detail: parsed.detail };
  } catch (error) {
    return {
      channel: "calendar",
      status: "failed",
      stored: 0,
      skipped: 0,
      detail: error instanceof Error ? error.message : "Calendar browser check failed",
    };
  }
}

export function rememberGoogleBrowserCheck(store: JobStore, result: GoogleBrowserResult): void {
  store.setSetting(`lastChannel:${result.channel}`, JSON.stringify(result));
}
