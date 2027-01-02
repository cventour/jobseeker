import { normalizeId } from "@jobseeker/core";
import type { JobStore } from "../db/store.js";
import type { SecretStore } from "../secrets/keychain.js";
import { isJobRelated, parseMailbox } from "./classify.js";
import { accessTokenFor, googleErrorStatus, googleGet, readTokens } from "./google-session.js";
import type { ChannelConnector, ConnectorStatus } from "./types.js";
import { loadSettings } from "../settings.js";

interface GmailHeader {
  name: string;
  value: string;
}

interface GmailMessage {
  id: string;
  threadId: string;
  labelIds?: string[];
  snippet?: string;
  internalDate?: string;
  payload?: GmailPart & { headers?: GmailHeader[] };
}

interface GmailPart {
  mimeType?: string;
  body?: { data?: string };
  parts?: GmailPart[];
}

function header(message: GmailMessage, name: string): string {
  return (
    message.payload?.headers?.find((item) => item.name.toLowerCase() === name.toLowerCase())
      ?.value ?? ""
  );
}

function decodeData(data: string): string {
  return Buffer.from(data.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8");
}

function htmlToText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/\s+/g, " ")
    .trim();
}

function collectParts(
  payload: GmailMessage["payload"],
  found: { plain?: string; html?: string },
): void {
  if (!payload) return;
  if (payload.mimeType === "text/plain" && payload.body?.data && !found.plain) {
    found.plain = decodeData(payload.body.data);
  }
  if (payload.mimeType === "text/html" && payload.body?.data && !found.html) {
    found.html = decodeData(payload.body.data);
  }
  for (const part of payload.parts ?? []) collectParts(part, found);
}

function decodeBody(message: GmailMessage): string {
  const found: { plain?: string; html?: string } = {};
  if (message.payload?.body?.data && !message.payload.parts?.length) {
    if (message.payload.mimeType === "text/html")
      found.html = decodeData(message.payload.body.data);
    else found.plain = decodeData(message.payload.body.data);
  }
  collectParts(message.payload, found);
  if (found.plain) return found.plain;
  if (found.html) return htmlToText(found.html);
  return message.snippet ?? "";
}

export class GmailConnector implements ChannelConnector {
  readonly id = "gmail" as const;
  readonly label = "Gmail";

  constructor(
    private readonly store: JobStore,
    private readonly secrets: SecretStore,
    private readonly clientId: () => string,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  async status(): Promise<ConnectorStatus> {
    const tokens = await readTokens(this.secrets, "gmail");
    const lastSync = this.store.getSetting("gmailLastSync");
    return {
      id: this.id,
      label: this.label,
      connected: Boolean(tokens),
      stubbed: false,
      scopes: ["https://www.googleapis.com/auth/gmail.readonly"],
      lastSync,
      detail: tokens
        ? "Read-only Gmail sync. JobSeeker never sends mail."
        : "Sign in to Google in the JobSeeker browser. JobSeeker reads the inbox list and never sends mail.",
    };
  }

  async sync(): Promise<{ stored: number; skipped: number; historyId: string }> {
    const clientId = this.clientId().trim();
    if (!clientId) throw new Error("Set your Google OAuth client id before syncing Gmail");
    const existing = await readTokens(this.secrets, "gmail");
    if (!existing) throw new Error("Gmail is not connected");
    const token = await accessTokenFor(this.secrets, "gmail", clientId, undefined, this.fetchImpl);
    const profile = (await googleGet(
      "https://gmail.googleapis.com/gmail/v1/users/me/profile",
      token,
      this.fetchImpl,
    )) as { emailAddress?: string; historyId?: string };
    if (profile.emailAddress) this.store.setSetting("gmailAddress", profile.emailAddress);
    const cursor = this.store.getSetting("gmailHistoryId");
    const backfillToken = this.store.getSetting("gmailBackfillPageToken");
    let ids: string[] = [];
    let historyId = cursor ?? "";
    let backfillDone = Boolean(cursor) && !backfillToken;
    if (cursor && !backfillToken) {
      try {
        const page = await this.historyIds(token, cursor);
        ids = page.ids;
        historyId = page.lastHistoryId ?? cursor;
      } catch (error) {
        if (googleErrorStatus(error) !== 404) throw error;
        this.store.setSetting("gmailHistoryId", "");
        backfillDone = false;
      }
    }
    if (!backfillDone) {
      if (!this.store.getSetting("gmailBackfillHistoryId") && profile.historyId) {
        this.store.setSetting("gmailBackfillHistoryId", profile.historyId);
      }
      const page = await this.backfillPage(token, backfillToken ?? "");
      ids = page.ids;
      if (page.nextPageToken) {
        this.store.setSetting("gmailBackfillPageToken", page.nextPageToken);
        historyId = "";
      } else {
        this.store.setSetting("gmailBackfillPageToken", "");
        historyId = this.store.getSetting("gmailBackfillHistoryId") || profile.historyId || "";
        this.store.setSetting("gmailBackfillHistoryId", "");
        backfillDone = true;
      }
    }
    let stored = 0;
    let skipped = 0;
    for (const id of ids) {
      const message = (await googleGet(
        `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(id)}?format=full`,
        token,
        this.fetchImpl,
      )) as GmailMessage;
      const subject = header(message, "Subject");
      const from = header(message, "From");
      const body = decodeBody(message);
      if (!isJobRelated(`${subject}\n${message.snippet ?? ""}\n${body}`)) {
        skipped += 1;
        continue;
      }
      this.storeMessage(message, subject, from, body);
      stored += 1;
    }
    if (historyId && backfillDone) this.store.setSetting("gmailHistoryId", historyId);
    this.store.setSetting("gmailLastSync", new Date().toISOString());
    return { stored, skipped, historyId };
  }

  private async backfillPage(
    token: string,
    pageToken: string,
  ): Promise<{ ids: string[]; nextPageToken: string }> {
    const months = loadSettings(this.store).gmailBackfillMonths;
    const windowMonths = Number.isFinite(months) && months > 0 ? Math.min(months, 120) : 12;
    const params = new URLSearchParams({
      maxResults: "50",
      q: `newer_than:${windowMonths}m`,
    });
    if (pageToken) params.set("pageToken", pageToken);
    const list = (await googleGet(
      `https://gmail.googleapis.com/gmail/v1/users/me/messages?${params}`,
      token,
      this.fetchImpl,
    )) as { messages?: Array<{ id: string }>; nextPageToken?: string };
    return {
      ids: (list.messages ?? []).map((item) => item.id),
      nextPageToken: list.nextPageToken ?? "",
    };
  }

  private async historyIds(
    token: string,
    startHistoryId: string,
  ): Promise<{ ids: string[]; lastHistoryId?: string }> {
    const ids = new Set<string>();
    let pageToken = "";
    let lastHistoryId: string | undefined;
    do {
      const params = new URLSearchParams({
        startHistoryId,
        historyTypes: "messageAdded",
      });
      if (pageToken) params.set("pageToken", pageToken);
      const history = (await googleGet(
        `https://gmail.googleapis.com/gmail/v1/users/me/history?${params}`,
        token,
        this.fetchImpl,
      )) as {
        history?: Array<{ id?: string; messagesAdded?: Array<{ message?: { id?: string } }> }>;
        nextPageToken?: string;
      };
      for (const entry of history.history ?? []) {
        if (entry.id) lastHistoryId = entry.id;
        for (const added of entry.messagesAdded ?? []) {
          if (added.message?.id) ids.add(added.message.id);
        }
      }
      pageToken = history.nextPageToken ?? "";
    } while (pageToken);
    return { ids: [...ids], lastHistoryId };
  }

  private storeMessage(message: GmailMessage, subject: string, from: string, body: string): void {
    const mailbox = parseMailbox(from);
    let contactId: string | null = null;
    if (mailbox.email) {
      const existing = this.store
        .listContacts()
        .find((contact) => contact.email?.toLowerCase() === mailbox.email?.toLowerCase());
      const contact = this.store.upsertContact({
        id: existing?.id,
        email: mailbox.email,
        name: existing?.name ?? mailbox.name,
      });
      contactId = contact.id;
    }
    const conversationId = normalizeId(`gmail_${message.threadId}`, "conv");
    const sentAt = message.internalDate
      ? new Date(Number(message.internalDate)).toISOString()
      : new Date().toISOString();
    this.store.upsertConversation({
      id: conversationId,
      channel: "gmail",
      subject,
      contact_id: contactId,
      thread_key: message.threadId,
      last_message_at: sentAt,
      unread: message.labelIds?.includes("UNREAD") ? 1 : 0,
    });
    this.store.upsertMessage({
      id: normalizeId(`gmail_${message.id}`, "msg"),
      conversation_id: conversationId,
      sent_at: sentAt,
      direction:
        mailbox.email &&
        mailbox.email.toLowerCase() === (this.store.getSetting("gmailAddress") ?? "").toLowerCase()
          ? "outbound"
          : "inbound",
      from_addr: mailbox.email,
      body: body.slice(0, 20000),
      summary: message.snippet ?? subject,
    });
  }
}
