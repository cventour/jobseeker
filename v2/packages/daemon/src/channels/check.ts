import fs from "node:fs";
import path from "node:path";
import type { JobStore } from "../db/store.js";
import type { AppSettings } from "../settings.js";
import { installReadOnlyGuard } from "../browser/guard.js";
import { paceHost } from "../browser/pace.js";
import { openBrowserProfile } from "../browser/sweep.js";
import { parseLinkedInInbox, type ThreadPreview } from "./linkedin-messages.js";
import {
  chatNameFromExportFile,
  parseWhatsAppChatList,
  parseWhatsAppExport,
  type ChatPreview,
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

function normalize(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

function matchContact(store: JobStore, name: string) {
  const needle = normalize(name);
  return store.listContacts().find((contact) => normalize(contact.name ?? "") === needle);
}

function matchRole(store: JobStore, text: string) {
  const haystack = normalize(text);
  return store
    .listRoles()
    .find(
      (role) =>
        haystack.includes(normalize(role.company_name)) || haystack.includes(normalize(role.title)),
    );
}

function storeThread(
  store: JobStore,
  channel: "linkedin" | "whatsapp",
  name: string,
  preview: string,
  unread: boolean,
): { matched: boolean } {
  const contact = matchContact(store, name);
  const role = matchRole(store, `${name} ${preview}`);
  const threadKey = `${channel}:${normalize(name)}`;
  const existing = store.listConversations().find((row) => row.thread_key === threadKey);
  const conversation = store.upsertConversation({
    id: existing?.id,
    channel,
    subject: name,
    contact_id: contact?.id ?? existing?.contact_id ?? null,
    related_application_id: existing?.related_application_id ?? null,
    thread_key: threadKey,
    last_message_at: new Date().toISOString(),
    unread: unread ? 1 : 0,
  });
  if (preview) {
    const already = store
      .listMessages(conversation.id)
      .some((message) => message.body === preview && message.from_addr === name);
    if (!already) {
      store.upsertMessage({
        conversation_id: conversation.id,
        direction: "inbound",
        from_addr: name,
        body: preview,
        summary: role ? `${name} · ${role.company_name}` : name,
      });
    }
  }
  return { matched: Boolean(contact || role) };
}

async function readPage(
  profileDir: string,
  url: string,
  allowedHosts: string[],
): Promise<PageSnapshot> {
  const context = await openBrowserProfile(profileDir, false);
  try {
    await installReadOnlyGuard(context, new Set(allowedHosts));
    await paceHost(new URL(url).hostname);
    const page = context.pages()[0] ?? (await context.newPage());
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 30000 });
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
      (await readPage(input.profileDir, "https://www.linkedin.com/messaging/", [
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
  if (!exportDir || !fs.existsSync(exportDir)) return [];
  return fs
    .readdirSync(exportDir)
    .filter((name) => name.toLowerCase().endsWith(".txt"))
    .map(chatNameFromExportFile)
    .filter(Boolean);
}

export async function previewWhatsAppChats(input: {
  settings: AppSettings;
  profileDir: string;
  page?: PageSnapshot;
}): Promise<{ state: "ok" | "login" | "layout" | "export"; chats: string[]; detail: string }> {
  if (input.settings.whatsappExportDir.trim()) {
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
    (await readPage(input.profileDir, "https://web.whatsapp.com/", [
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
      let stored = 0;
      let matched = 0;
      for (const file of fs.readdirSync(input.settings.whatsappExportDir)) {
        if (!file.toLowerCase().endsWith(".txt")) continue;
        const chat = chatNameFromExportFile(file);
        if (!allowed.has(normalize(chat))) continue;
        const text = fs.readFileSync(path.join(input.settings.whatsappExportDir, file), "utf8");
        const messages = parseWhatsAppExport(text, chat);
        const preview = messages.at(-1)?.body ?? "";
        if (storeThread(input.store, "whatsapp", chat, preview, false).matched) matched += 1;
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
      (await readPage(input.profileDir, "https://web.whatsapp.com/", [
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
      if (storeThread(input.store, "whatsapp", chat.name, chat.preview, chat.unread).matched) {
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
