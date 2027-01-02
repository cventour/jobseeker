import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  checkCalendarBrowser,
  checkGmailBrowser,
  isCalendarEditUrl,
  isGmailMessageUrl,
  parseCalendarAgenda,
  parseGmailInbox,
} from "../src/channels/google-browser.js";
import { tempRuntime } from "./helpers.js";

const fixtures = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures");

function fixture(name: string): string {
  return fs.readFileSync(path.join(fixtures, name), "utf8");
}

describe("Google browser reads", () => {
  it("reads inbox rows without treating a message URL as the list", () => {
    const parsed = parseGmailInbox(
      fixture("gmail-inbox.html"),
      "https://mail.google.com/mail/u/0/#inbox",
    );
    expect(parsed.state).toBe("ok");
    expect(parsed.rows.map((row) => row.subject)).toEqual(["Interview on Tuesday", "Weekend sale"]);
    expect(parsed.rows[0]?.unread).toBe(true);
    expect(isGmailMessageUrl("https://mail.google.com/mail/u/0/#inbox")).toBe(false);
    expect(isGmailMessageUrl("https://mail.google.com/mail/u/0/#inbox/thread-priya")).toBe(true);
  });

  it("asks for a Google sign-in instead of storing mail", async () => {
    const { runtime, cleanup } = tempRuntime();
    try {
      const result = await checkGmailBrowser({
        store: runtime.store,
        profileDir: runtime.paths.browserProfileDir,
        page: {
          url: "https://accounts.google.com/signin",
          html: fixture("gmail-login.html"),
        },
      });
      expect(result.status).toBe("login");
      expect(result.detail).toBe("Sign in to Google in the JobSeeker browser");
      expect(runtime.store.listConversations()).toHaveLength(0);
    } finally {
      cleanup();
    }
  });

  it("stores job-related inbox rows and calendar events from fixtures", async () => {
    const { runtime, cleanup } = tempRuntime();
    try {
      const gmail = await checkGmailBrowser({
        store: runtime.store,
        profileDir: runtime.paths.browserProfileDir,
        page: {
          url: "https://mail.google.com/mail/u/0/#inbox",
          html: fixture("gmail-inbox.html"),
        },
      });
      expect(gmail.status).toBe("ok");
      expect(gmail.stored).toBe(1);
      expect(gmail.skipped).toBe(1);
      expect(runtime.store.listConversations().some((row) => row.channel === "gmail")).toBe(true);

      const calendar = await checkCalendarBrowser({
        store: runtime.store,
        profileDir: runtime.paths.browserProfileDir,
        page: {
          url: "https://calendar.google.com/calendar/u/0/r/agenda",
          html: fixture("calendar-agenda.html"),
        },
      });
      expect(calendar.status).toBe("ok");
      expect(calendar.stored).toBe(1);
      expect(
        parseCalendarAgenda(fixture("calendar-agenda.html"), "https://calendar.google.com/").rows,
      ).toHaveLength(2);
      expect(isCalendarEditUrl("https://calendar.google.com/calendar/u/0/r/eventedit/abc")).toBe(
        true,
      );
    } finally {
      cleanup();
    }
  });
});
