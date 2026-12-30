import { normalizeId } from "@jobseeker/core";
import type { JobStore } from "../db/store.js";
import type { SecretStore } from "../secrets/keychain.js";
import { isJobRelated, parseMailbox } from "./classify.js";
import { accessTokenFor, googleGet, readTokens } from "./google-session.js";
import type { ChannelConnector, ConnectorStatus } from "./types.js";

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
  payload?: {
    headers?: GmailHeader[];
    body?: { data?: string };
    parts?: Array<{ mimeType?: string; body?: { data?: string } }>;
  };
}

function header(message: GmailMessage, name: string): string {
  return (
    message.payload?.headers?.find((item) => item.name.toLowerCase() === name.toLowerCase())
      ?.value ?? ""
  );
}

function decodeBody(message: GmailMessage): string {
  const data =
    message.payload?.body?.data ??
    message.payload?.parts?.find((part) => part.mimeType === "text/plain")?.body?.data;
  if (!data) return message.snippet ?? "";
  return Buffer.from(data.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8");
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
        : "Connect Gmail with a read-only scope. You supply your own Google OAuth client id.",
    };
  }

  async sync(): Promise<{ stored: number; skipped: number; historyId: string }> {
    const clientId = this.clientId().trim();
    if (!clientId) throw new Error("Set your Google OAuth client id before syncing Gmail");
    const token = await accessTokenFor(this.secrets, "gmail", clientId, undefined, this.fetchImpl);
    const cursor = this.store.getSetting("gmailHistoryId");
    const ids = cursor ? await this.historyIds(token, cursor) : await this.initialIds(token);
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
    const profile = (await googleGet(
      "https://gmail.googleapis.com/gmail/v1/users/me/profile",
      token,
      this.fetchImpl,
    )) as { historyId?: string };
    const historyId = profile.historyId ?? cursor ?? "";
    if (historyId) this.store.setSetting("gmailHistoryId", historyId);
    this.store.setSetting("gmailLastSync", new Date().toISOString());
    return { stored, skipped, historyId };
  }

  private async initialIds(token: string): Promise<string[]> {
    const list = (await googleGet(
      "https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=50",
      token,
      this.fetchImpl,
    )) as { messages?: Array<{ id: string }> };
    return (list.messages ?? []).map((item) => item.id);
  }

  private async historyIds(token: string, startHistoryId: string): Promise<string[]> {
    const history = (await googleGet(
      `https://gmail.googleapis.com/gmail/v1/users/me/history?startHistoryId=${encodeURIComponent(startHistoryId)}&historyTypes=messageAdded`,
      token,
      this.fetchImpl,
    )) as {
      history?: Array<{ messagesAdded?: Array<{ message?: { id?: string } }> }>;
    };
    const ids = new Set<string>();
    for (const entry of history.history ?? []) {
      for (const added of entry.messagesAdded ?? []) {
        if (added.message?.id) ids.add(added.message.id);
      }
    }
    return [...ids];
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
      direction: "inbound",
      from_addr: mailbox.email,
      body: body.slice(0, 20000),
      summary: message.snippet ?? subject,
    });
  }
}
