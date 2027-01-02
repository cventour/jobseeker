import { normalizeId } from "@jobseeker/core";
import type { JobStore } from "../db/store.js";
import { installReadOnlyGuard } from "../browser/guard.js";
import { paceHost } from "../browser/pace.js";
import { openBrowserProfile } from "../browser/sweep.js";
import { isJobRelated, parseMailbox } from "../connectors/classify.js";
import type { PageSnapshot } from "./check.js";
import {
  attr,
  extractInner,
  innerHtmlByClass,
  stripScriptsAndStyles,
  textContent,
} from "./html-text.js";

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

export function isGoogleSignIn(url: string, html: string): boolean {
  try {
    const host = new URL(url).hostname.toLowerCase();
    if (host === "accounts.google.com" || host.endsWith(".accounts.google.com")) return true;
  } catch {
    // Fall through to the page text.
  }
  const text = textContent(stripScriptsAndStyles(html));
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
  const clean = stripScriptsAndStyles(html);
  const rows: GmailInboxRow[] = [];
  let incomplete = 0;
  const rowRe = /<tr\b([^>]*\bclass="[^"]*\bzA\b[^"]*"[^>]*)>([\s\S]*?)<\/tr>/gi;
  let match: RegExpExecArray | null;
  while ((match = rowRe.exec(clean))) {
    const open = match[1] ?? "";
    const body = match[2] ?? "";
    const senderTag = /<span\b[^>]*\bemail="[^"]*"[^>]*>/i.exec(body)?.[0] ?? "";
    const email = attr(senderTag, "email") || null;
    const name = attr(senderTag, "name") || textContent(senderTag) || email || "";
    const subjectInner = innerHtmlByClass(body, "bog");
    const snippetInner = innerHtmlByClass(body, "y2");
    const containerInner = innerHtmlByClass(body, "y6") ?? innerHtmlByClass(body, "xT");
    let subject = subjectInner == null ? "" : textContent(subjectInner);
    const snippet = snippetInner == null ? "" : textContent(snippetInner).replace(/^[-–—]\s*/, "");
    if (!subject && !snippet && containerInner != null) {
      subject = textContent(containerInner);
    }
    const id =
      attr(open, "data-legacy-thread-id") ||
      attr(body, "data-legacy-thread-id") ||
      attr(open, "id") ||
      `${email ?? name}:${subject}`;
    const hasSender = Boolean(name || email);
    const hasContentElement =
      subjectInner != null || snippetInner != null || containerInner != null;
    if (!hasSender || !hasContentElement) {
      incomplete += 1;
      continue;
    }
    rows.push({
      id,
      from: name || email || "unknown",
      email,
      subject: subject || "(no subject)",
      snippet,
      unread: /\bzE\b/.test(open),
    });
  }
  if (rows.length === 0 || incomplete > 0) {
    return {
      state: "layout",
      rows: [],
      detail:
        incomplete > 0
          ? "Gmail opened, but some inbox rows were incomplete and could not be read."
          : "Gmail opened, but the inbox list could not be read.",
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
  const clean = stripScriptsAndStyles(html);
  const chips = elementsWithAttr(clean, "data-eventid");
  const rows: CalendarAgendaRow[] = [];
  for (const chip of chips) {
    const id = attr(chip.open, "data-eventid");
    const label = attr(chip.open, "aria-label") || chip.innerLabel;
    const title = calendarTitle(label, chip.inner);
    const when = calendarWhen(label, chip.inner);
    if (!id || !title) {
      return {
        state: "layout",
        rows: [],
        detail: "Calendar opened, but an agenda event title could not be read.",
      };
    }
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

const MONTHS: Record<string, string> = {
  january: "01",
  jan: "01",
  february: "02",
  feb: "02",
  march: "03",
  mar: "03",
  april: "04",
  apr: "04",
  may: "05",
  june: "06",
  jun: "06",
  july: "07",
  jul: "07",
  august: "08",
  aug: "08",
  september: "09",
  sep: "09",
  sept: "09",
  october: "10",
  oct: "10",
  november: "11",
  nov: "11",
  december: "12",
  dec: "12",
};

function elementsWithAttr(
  html: string,
  name: string,
): Array<{ open: string; inner: string; innerLabel: string }> {
  const found: Array<{ open: string; inner: string; innerLabel: string }> = [];
  const pattern = new RegExp(`<([a-zA-Z0-9]+)\\b([^>]*\\b${name}="[^"]*"[^>]*)>`, "gi");
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(html))) {
    const tag = match[1] ?? "div";
    const open = match[0] ?? "";
    const inner = extractInner(html, tag, match.index + open.length);
    const nestedLabel = /<[^>]*\baria-label="([^"]+)"[^>]*>/i.exec(inner)?.[1]?.trim() ?? "";
    found.push({ open, inner, innerLabel: nestedLabel });
    pattern.lastIndex = match.index + open.length;
  }
  return found;
}

const MONTH_NAME = Object.keys(MONTHS).join("|");
const WEEKDAY_NAME = "monday|tuesday|wednesday|thursday|friday|saturday|sunday";
const TIME_TOKEN = String.raw`\d{1,2}(?::\d{2})?\s*(?:am|pm)?`;
const TIME_RANGE = new RegExp(
  String.raw`\b${TIME_TOKEN}\s*(?:to|–|-)\s*${TIME_TOKEN}\b|\b\d{1,2}:\d{2}\s*(?:am|pm)?\b|\b\d{1,2}\s*(?:am|pm)\b`,
  "gi",
);
const DATE_EXPR = new RegExp(
  String.raw`\b(?:(?:${WEEKDAY_NAME}),\s*)?(?:(?:${MONTH_NAME})\s+\d{1,2},\s*\d{4}|\d{1,2}\s+(?:${MONTH_NAME})\s+\d{4}|\d{4}-\d{2}-\d{2})\b`,
  "gi",
);

function visibleCalendarTitle(inner: string): string {
  const match = /<([a-zA-Z0-9]+)\b[^>]*\baria-hidden="true"[^>]*>/i.exec(inner);
  if (!match?.[1]) return "";
  return textContent(extractInner(inner, match[1], match.index + match[0].length));
}

function titleFromCalendarLabel(label: string): string {
  return label
    .replace(DATE_EXPR, " ")
    .replace(TIME_RANGE, " ")
    .replace(/\ball day\b/gi, " ")
    .replace(/\b(?:accepted|declined|tentative|needs rsvp)\b/gi, " ")
    .replace(/\blocation:\s*[^,]+/gi, " ")
    .replace(/\s*,\s*/g, ", ")
    .replace(/(?:,\s*)+/g, ", ")
    .replace(/^[,\s]+|[,\s]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function calendarTitle(label: string, inner: string): string | null {
  const visible = visibleCalendarTitle(inner);
  const fromLabel = titleFromCalendarLabel(label);
  if (
    visible &&
    fromLabel &&
    visible !== fromLabel &&
    !fromLabel.includes(visible) &&
    !visible.includes(fromLabel)
  ) {
    return null;
  }
  return visible || fromLabel || null;
}

function clock(value: string): string | null {
  const match = /^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/i.exec(value.trim());
  if (!match) return null;
  let hour = Number(match[1]);
  const minute = match[2] ?? "00";
  const meridiem = match[3]?.toLowerCase();
  if (meridiem === "pm" && hour < 12) hour += 12;
  if (meridiem === "am" && hour === 12) hour = 0;
  return `${String(hour).padStart(2, "0")}:${minute}`;
}

function calendarWhen(label: string, inner: string): string | null {
  const text = `${label} ${textContent(inner)}`;
  const iso = /\b(\d{4}-\d{2}-\d{2})(?:[tT ](\d{2}:\d{2}))?/.exec(text);
  if (iso?.[1]) return iso[2] ? `${iso[1]}T${iso[2]}:00` : iso[1];
  const date = new RegExp(
    `\\b(${Object.keys(MONTHS).join("|")})\\s+(\\d{1,2}),\\s*(\\d{4})\\b`,
    "i",
  ).exec(text);
  const time = /\b(\d{1,2}:\d{2}\s*(?:am|pm)?|\d{1,2}\s*(?:am|pm))\b/i.exec(text);
  if (!date) return null;
  const month = MONTHS[date[1]?.toLowerCase() ?? ""];
  const day = String(Number(date[2])).padStart(2, "0");
  const year = date[3];
  if (!month || !year) return null;
  const start = time ? clock(time[1] ?? "") : null;
  return start ? `${year}-${month}-${day}T${start}:00` : `${year}-${month}-${day}`;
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
