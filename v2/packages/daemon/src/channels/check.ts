import path from "node:path";
import type { JobStore } from "../db/store.js";
import type { AppSettings } from "../settings.js";
import { installReadOnlyGuard } from "../browser/guard.js";
import { paceHost } from "../browser/pace.js";
import { openBrowserProfile } from "../browser/sweep.js";
import { listSafeExportFiles, resolveExportDir } from "./export-dir.js";
import { parseLinkedInInbox, type ThreadPreview } from "./linkedin-messages.js";
import {
  chatNameFromExportFile,
  parseExportTimestamp,
  parseWhatsAppChatList,
  readWhatsAppExportFile,
  type ChatPreview,
  type ExportMessage,
} from "./whatsapp.js";

export interface ChannelCheckResult {
  channel: "linkedin" | "whatsapp";
  status: "ok" | "skipped" | "login" | "failed";
  stored: number;
  matched: number;
  detail: string;
  chats?: string[];
}

export interface PageSnapshot {
  url: string;
  html: string;
}

/**
 * Chat checks only open the inbox or chat-list URL. They never click a row, so
 * they never navigate into `/messaging/thread/` or a WhatsApp conversation.
 * Playwright's request route does not cover WebSockets. That is acceptable here
 * because reading the list does not open a chat: WhatsApp and LinkedIn mark a
 * thread read when the conversation view loads, and this adapter never loads it.
 */
export const CHANNEL_LIST_URLS = {
  linkedin: "https://www.linkedin.com/messaging/",
  whatsapp: "https://web.whatsapp.com/",
} as const;

export function isThreadOrChatUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase();
    const pathName = parsed.pathname.toLowerCase();
    if (host.endsWith("linkedin.com") && /\/messaging\/thread\//.test(pathName)) return true;
    if (host === "web.whatsapp.com" && pathName !== "/" && pathName !== "") return true;
    return false;
  } catch {
    return false;
  }
}

function normalize(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

function matchContact(store: JobStore, name: string) {
  const needle = normalize(name);
  if (!needle) return undefined;
  return store.listContacts().find((contact) => normalize(contact.name ?? "") === needle);
}

function wholeWord(haystack: string, needle: string): boolean {
  const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?:^|[^\\p{L}\\p{N}])${escaped}(?:$|[^\\p{L}\\p{N}])`, "iu").test(haystack);
}

export function matchRole(store: JobStore, text: string) {
  const haystack = normalize(text);
  return store.listRoles().find((role) => {
    const company = normalize(role.company_name);
    const title = normalize(role.title);
    const companyHit = company.length >= 3 && wholeWord(haystack, company);
    const titleHit = title.length >= 3 && wholeWord(haystack, title);
    return companyHit || titleHit;
  });
}

function ownerNames(store: JobStore, settings?: AppSettings): string[] {
  return [store.getProfile().display_name, settings?.displayName, "You"]
    .map((value) => normalize(value ?? ""))
    .filter(Boolean);
}

function directionFor(from: string, owners: string[]): "inbound" | "outbound" {
  const sender = normalize(from.replace(/^You:\s*/i, "You"));
  if (owners.includes(sender) || /^you\b/i.test(from)) return "outbound";
  return "inbound";
}

function storeMessages(
  store: JobStore,
  conversationId: string,
  messages: Array<{
    from: string;
    body: string;
    sentAt?: string | null;
    direction: "inbound" | "outbound";
    summary: string;
  }>,
): void {
  const existing = store.listMessages(conversationId);
  for (const message of messages) {
    if (!message.body) continue;
    const already = existing.some(
      (row) => row.body === message.body && row.from_addr === message.from,
    );
    if (already) continue;
    store.upsertMessage({
      conversation_id: conversationId,
      direction: message.direction,
      from_addr: message.from,
      body: message.body,
      summary: message.summary,
      sent_at: message.sentAt ?? undefined,
    });
  }
}

function storeThread(
  store: JobStore,
  channel: "linkedin" | "whatsapp",
  name: string,
  preview: string,
  unread: boolean,
  options?: {
    lastMessageAt?: string | null;
    from?: string;
    settings?: AppSettings;
  },
): { matched: boolean } {
  const contact = matchContact(store, name);
  const role = matchRole(store, `${name} ${preview}`);
  const threadKey = `${channel}:${normalize(name)}`;
  const existing = store.listConversations().find((row) => row.thread_key === threadKey);
  const from = options?.from ?? name;
  const owners = ownerNames(store, options?.settings);
  const direction = directionFor(preview.startsWith("You:") ? "You" : from, owners);
  const conversation = store.upsertConversation({
    id: existing?.id,
    channel,
    subject: name,
    contact_id: contact?.id ?? existing?.contact_id ?? null,
    related_application_id: existing?.related_application_id ?? null,
    thread_key: threadKey,
    last_message_at: options?.lastMessageAt ?? new Date().toISOString(),
    unread: unread ? 1 : 0,
  });
  if (preview) {
    storeMessages(store, conversation.id, [
      {
        from,
        body: preview,
        sentAt: options?.lastMessageAt,
        direction,
        summary: role ? `${name} · ${role.company_name}` : name,
      },
    ]);
  }
  return { matched: Boolean(contact) };
}

function storeExportChat(
  store: JobStore,
  settings: AppSettings,
  chat: string,
  messages: ExportMessage[],
): { matched: boolean } {
  const last = messages.at(-1);
  const lastAt = last ? parseExportTimestamp(last.sentAt) : null;
  const stored = storeThread(store, "whatsapp", chat, last?.body ?? "", false, {
    lastMessageAt: lastAt,
    from: last?.from ?? chat,
    settings,
  });
  const conversation = store
    .listConversations()
    .find((row) => row.thread_key === `whatsapp:${normalize(chat)}`);
  if (!conversation) return stored;
  const owners = ownerNames(store, settings);
  const role = matchRole(store, `${chat} ${last?.body ?? ""}`);
  storeMessages(
    store,
    conversation.id,
    messages.map((message) => ({
      from: message.from,
      body: message.body,
      sentAt: parseExportTimestamp(message.sentAt),
      direction: directionFor(message.from, owners),
      summary: role ? `${chat} · ${role.company_name}` : chat,
    })),
  );
  if (lastAt) {
    store.upsertConversation({
      id: conversation.id,
      channel: "whatsapp",
      last_message_at: lastAt,
    });
  }
  return stored;
}

async function readPage(
  profileDir: string,
  url: string,
  allowedHosts: string[],
): Promise<PageSnapshot> {
  if (isThreadOrChatUrl(url)) {
    throw new Error("Chat checks only open the inbox or chat list.");
  }
  const context = await openBrowserProfile(profileDir, false);
  try {
    await installReadOnlyGuard(context, new Set(allowedHosts));
    await paceHost(new URL(url).hostname);
    const page = context.pages()[0] ?? (await context.newPage());
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 30000 });
    if (isThreadOrChatUrl(page.url())) {
      await page.goto(url, { waitUntil: "domcontentloaded", timeout: 30000 });
    }
    return { url: page.url(), html: await page.content() };
  } finally {
    await context.close();
  }
}

export async function checkLinkedInMessages(input: {
  store: JobStore;
  profileDir: string;
  page?: PageSnapshot;
}): Promise<ChannelCheckResult> {
  try {
    if (!input.page && process.env.VITEST) {
      return {
        channel: "linkedin",
        status: "skipped",
        stored: 0,
        matched: 0,
        detail: "Live LinkedIn checks are skipped in tests.",
      };
    }
    const page =
      input.page ??
      (await readPage(input.profileDir, CHANNEL_LIST_URLS.linkedin, [
        "www.linkedin.com",
        "linkedin.com",
      ]));
    const parsed = parseLinkedInInbox(page.html, page.url);
    if (parsed.state === "login") {
      return {
        channel: "linkedin",
        status: "login",
        stored: 0,
        matched: 0,
        detail: parsed.detail,
      };
    }
    if (parsed.state === "layout") {
      return {
        channel: "linkedin",
        status: "failed",
        stored: 0,
        matched: 0,
        detail: parsed.detail,
      };
    }
    let matched = 0;
    for (const thread of parsed.threads) {
      if (
        storeThread(input.store, "linkedin", thread.name, thread.preview, thread.unread).matched
      ) {
        matched += 1;
      }
    }
    return {
      channel: "linkedin",
      status: "ok",
      stored: parsed.threads.length,
      matched,
      detail: parsed.detail,
    };
  } catch (error) {
    return {
      channel: "linkedin",
      status: "failed",
      stored: 0,
      matched: 0,
      detail: error instanceof Error ? error.message : "LinkedIn messages check failed",
    };
  }
}

export function listWhatsAppExportChats(exportDir: string): string[] {
  try {
    return listSafeExportFiles(exportDir)
      .map((file) => chatNameFromExportFile(path.basename(file)))
      .filter(Boolean);
  } catch {
    return [];
  }
}

export async function previewWhatsAppChats(input: {
  settings: AppSettings;
  profileDir: string;
  page?: PageSnapshot;
}): Promise<{ state: "ok" | "login" | "layout" | "export"; chats: string[]; detail: string }> {
  if (input.settings.whatsappExportDir.trim()) {
    try {
      resolveExportDir(input.settings.whatsappExportDir);
    } catch (error) {
      return {
        state: "layout",
        chats: [],
        detail: error instanceof Error ? error.message : "WhatsApp export folder is invalid.",
      };
    }
    const chats = listWhatsAppExportChats(input.settings.whatsappExportDir);
    return {
      state: "export",
      chats,
      detail: chats.length
        ? "Choose which exported chats JobSeeker may read."
        : "No WhatsApp export files were found in that folder.",
    };
  }
  if (!input.page && process.env.VITEST) {
    return {
      state: "layout",
      chats: [],
      detail: "Live WhatsApp checks are skipped in tests.",
    };
  }
  const page =
    input.page ??
    (await readPage(input.profileDir, CHANNEL_LIST_URLS.whatsapp, [
      "web.whatsapp.com",
      "www.whatsapp.com",
    ]));
  const parsed = parseWhatsAppChatList(page.html, page.url);
  return {
    state: parsed.state,
    chats: parsed.chats.map((chat) => chat.name),
    detail: parsed.detail,
  };
}

export async function checkWhatsAppDigest(input: {
  store: JobStore;
  settings: AppSettings;
  profileDir: string;
  page?: PageSnapshot;
}): Promise<ChannelCheckResult> {
  if (!input.settings.whatsappDigestEnabled) {
    return {
      channel: "whatsapp",
      status: "skipped",
      stored: 0,
      matched: 0,
      detail: "WhatsApp digest is off.",
    };
  }
  if (!input.settings.whatsappConsentAt || input.settings.whatsappChats.length === 0) {
    return {
      channel: "whatsapp",
      status: "failed",
      stored: 0,
      matched: 0,
      detail: "Choose the WhatsApp chats to read and confirm consent first.",
    };
  }
  const allowed = new Set(input.settings.whatsappChats.map(normalize));
  try {
    if (input.settings.whatsappExportDir.trim()) {
      resolveExportDir(input.settings.whatsappExportDir);
      let stored = 0;
      let matched = 0;
      for (const file of listSafeExportFiles(input.settings.whatsappExportDir)) {
        const chat = chatNameFromExportFile(path.basename(file));
        if (!allowed.has(normalize(chat))) continue;
        const messages = readWhatsAppExportFile(file, chat);
        if (storeExportChat(input.store, input.settings, chat, messages).matched) matched += 1;
        stored += 1;
      }
      return {
        channel: "whatsapp",
        status: "ok",
        stored,
        matched,
        detail: `${stored} selected export chats read. Nothing was sent.`,
      };
    }

    if (!input.page && process.env.VITEST) {
      return {
        channel: "whatsapp",
        status: "skipped",
        stored: 0,
        matched: 0,
        detail: "Live WhatsApp checks are skipped in tests.",
      };
    }
    const page =
      input.page ??
      (await readPage(input.profileDir, CHANNEL_LIST_URLS.whatsapp, [
        "web.whatsapp.com",
        "www.whatsapp.com",
      ]));
    const parsed = parseWhatsAppChatList(page.html, page.url);
    if (parsed.state === "login") {
      return {
        channel: "whatsapp",
        status: "login",
        stored: 0,
        matched: 0,
        detail: parsed.detail,
      };
    }
    if (parsed.state === "layout") {
      return {
        channel: "whatsapp",
        status: "failed",
        stored: 0,
        matched: 0,
        detail: parsed.detail,
      };
    }
    const selected = parsed.chats.filter((chat: ChatPreview) => allowed.has(normalize(chat.name)));
    let matched = 0;
    for (const chat of selected) {
      if (
        storeThread(input.store, "whatsapp", chat.name, chat.preview, chat.unread, {
          settings: input.settings,
        }).matched
      ) {
        matched += 1;
      }
    }
    return {
      channel: "whatsapp",
      status: "ok",
      stored: selected.length,
      matched,
      detail: `${selected.length} selected chats read from the chat list. Threads were not opened.`,
      chats: parsed.chats.map((chat) => chat.name),
    };
  } catch (error) {
    return {
      channel: "whatsapp",
      status: "failed",
      stored: 0,
      matched: 0,
      detail: error instanceof Error ? error.message : "WhatsApp digest failed",
    };
  }
}

export function rememberChannelCheck(store: JobStore, result: ChannelCheckResult): void {
  store.setSetting(`lastChannel:${result.channel}`, JSON.stringify(result));
}

export type { ThreadPreview };
