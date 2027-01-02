import { normalizeId } from "@jobseeker/core";
import type { JobStore } from "../db/store.js";
import type { SecretStore } from "../secrets/keychain.js";
import { isJobRelated } from "./classify.js";
import { accessTokenFor, googleErrorStatus, googleGet, readTokens } from "./google-session.js";
import type { ChannelConnector, ConnectorStatus } from "./types.js";

interface CalendarEvent {
  id: string;
  status?: string;
  summary?: string;
  description?: string;
  start?: { dateTime?: string; date?: string };
  attendees?: Array<{ email?: string; displayName?: string; self?: boolean }>;
}

export class CalendarConnector implements ChannelConnector {
  readonly id = "calendar" as const;
  readonly label = "Calendar";

  constructor(
    private readonly store: JobStore,
    private readonly secrets: SecretStore,
    private readonly clientId: () => string,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  async status(): Promise<ConnectorStatus> {
    const tokens = await readTokens(this.secrets, "calendar");
    return {
      id: this.id,
      label: this.label,
      connected: Boolean(tokens),
      stubbed: false,
      scopes: ["https://www.googleapis.com/auth/calendar.readonly"],
      lastSync: this.store.getSetting("calendarLastSync"),
      detail: tokens
        ? "Read-only Calendar sync. JobSeeker never creates or edits events."
        : "Sign in to Google in the JobSeeker browser. JobSeeker reads the agenda and never edits events.",
    };
  }

  async sync(): Promise<{ stored: number; skipped: number; syncToken: string }> {
    const clientId = this.clientId().trim();
    if (!clientId) throw new Error("Set your Google OAuth client id before syncing Calendar");
    const existing = await readTokens(this.secrets, "calendar");
    if (!existing) throw new Error("Calendar is not connected");
    const token = await accessTokenFor(
      this.secrets,
      "calendar",
      clientId,
      undefined,
      this.fetchImpl,
    );
    const cursor = this.store.getSetting("calendarSyncToken") ?? "";
    let stored = 0;
    let skipped = 0;
    let syncToken = cursor;
    try {
      const page = await this.readPages(token, cursor);
      stored = page.stored;
      skipped = page.skipped;
      syncToken = page.syncToken || cursor;
    } catch (error) {
      if (googleErrorStatus(error) !== 410) throw error;
      this.store.setSetting("calendarSyncToken", "");
      const page = await this.readPages(token, "");
      stored = page.stored;
      skipped = page.skipped;
      syncToken = page.syncToken;
    }
    if (syncToken) this.store.setSetting("calendarSyncToken", syncToken);
    this.store.setSetting("calendarLastSync", new Date().toISOString());
    return { stored, skipped, syncToken };
  }

  private async readPages(
    token: string,
    cursor: string,
  ): Promise<{ stored: number; skipped: number; syncToken: string }> {
    let stored = 0;
    let skipped = 0;
    let pageToken = "";
    let syncToken = "";
    do {
      const params = new URLSearchParams({ maxResults: "50", singleEvents: "true" });
      if (cursor) params.set("syncToken", cursor);
      else params.set("timeMin", new Date(Date.now() - 14 * 86400000).toISOString());
      if (pageToken) params.set("pageToken", pageToken);
      const page = (await googleGet(
        `https://www.googleapis.com/calendar/v3/calendars/primary/events?${params}`,
        token,
        this.fetchImpl,
      )) as { items?: CalendarEvent[]; nextPageToken?: string; nextSyncToken?: string };
      for (const event of page.items ?? []) {
        if (event.status === "cancelled") {
          this.markCancelled(event.id);
          skipped += 1;
          continue;
        }
        const text = `${event.summary ?? ""}\n${event.description ?? ""}`;
        if (!isJobRelated(text)) {
          skipped += 1;
          continue;
        }
        this.storeEvent(event);
        stored += 1;
      }
      pageToken = page.nextPageToken ?? "";
      if (!pageToken) syncToken = page.nextSyncToken ?? "";
    } while (pageToken);
    return { stored, skipped, syncToken };
  }

  private markCancelled(eventId: string): void {
    const taskId = normalizeId(`cal_${eventId}`, "task");
    const task = this.store.getTask(taskId);
    if (task) this.store.upsertTask({ ...task, status: "cancelled" });
  }

  private storeEvent(event: CalendarEvent): void {
    const when = event.start?.dateTime ?? event.start?.date ?? null;
    const other = event.attendees?.find((attendee) => !attendee.self && attendee.email);
    let contactId: string | null = null;
    if (other?.email) {
      const existing = this.store
        .listContacts()
        .find((contact) => contact.email?.toLowerCase() === other.email?.toLowerCase());
      const contact = this.store.upsertContact({
        id: existing?.id,
        email: other.email,
        name: existing?.name ?? other.displayName ?? null,
      });
      contactId = contact.id;
    }
    const conversationId = normalizeId(`cal_${event.id}`, "conv");
    this.store.upsertConversation({
      id: conversationId,
      channel: "calendar",
      subject: event.summary ?? "Interview",
      contact_id: contactId,
      thread_key: event.id,
      last_message_at: when,
      unread: 0,
    });
    this.store.upsertTask({
      id: normalizeId(`cal_${event.id}`, "task"),
      due_date: when?.slice(0, 10) ?? null,
      type: "interview",
      who: other?.displayName ?? other?.email ?? null,
      related_id: conversationId,
      status: "open",
      detail: event.summary ?? "Interview",
    });
  }
}
