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
  it("reads nested Gmail subject and snippet text from real inbox row markup", () => {
    const parsed = parseGmailInbox(
      fixture("gmail-inbox.html"),
      "https://mail.google.com/mail/u/0/#inbox",
    );
    expect(parsed.state).toBe("ok");
    expect(parsed.rows.map((row) => row.subject)).toEqual(["Interview on Tuesday", "Weekend sale"]);
    expect(parsed.rows.map((row) => row.snippet)).toEqual([
      "Can we talk about the security role?",
      "Shoes are half price",
    ]);
    expect(parsed.rows[0]?.id).toBe("thread-priya");
    expect(parsed.rows[0]?.unread).toBe(true);
    expect(isGmailMessageUrl("https://mail.google.com/mail/u/0/#inbox")).toBe(false);
    expect(isGmailMessageUrl("https://mail.google.com/mail/u/0/#inbox/thread-priya")).toBe(true);
  });

  it("reports a degraded Gmail status when a row has no usable sender, subject, or snippet", () => {
    const parsed = parseGmailInbox(
      fixture("gmail-inbox-incomplete.html"),
      "https://mail.google.com/mail/u/0/#inbox",
    );
    expect(parsed.state).toBe("layout");
    expect(parsed.detail).toMatch(/could not be read|incomplete/i);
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

  it("stores job-related inbox rows from nested Gmail snippets", async () => {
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
      const conversation = runtime.store.listConversations().find((row) => row.channel === "gmail");
      expect(conversation?.subject).toBe("Interview on Tuesday");
      const message = runtime.store.listMessages(conversation?.id ?? "");
      expect(message[0]?.body).toContain("security role");
    } finally {
      cleanup();
    }
  });

  it("reads Calendar titles and times from schedule-view accessible labels", () => {
    const parsed = parseCalendarAgenda(
      fixture("calendar-agenda.html"),
      "https://calendar.google.com/calendar/u/0/r/agenda",
    );
    expect(parsed.state).toBe("ok");
    expect(parsed.rows.map((row) => row.title)).toEqual(["Interview with Northwind", "Dentist"]);
    expect(parsed.rows[0]?.when).toBe("2027-01-05T10:00:00");
    expect(parsed.rows[1]?.when).toBe("2027-01-06T09:00:00");
    expect(isCalendarEditUrl("https://calendar.google.com/calendar/u/0/r/eventedit/abc")).toBe(
      true,
    );
  });

  it("fails the Calendar check when an agenda row has no readable title", async () => {
    const parsed = parseCalendarAgenda(
      fixture("calendar-agenda-unreadable.html"),
      "https://calendar.google.com/calendar/u/0/r/agenda",
    );
    expect(parsed.state).toBe("layout");
    expect(parsed.rows).toHaveLength(0);

    const { runtime, cleanup } = tempRuntime();
    try {
      const calendar = await checkCalendarBrowser({
        store: runtime.store,
        profileDir: runtime.paths.browserProfileDir,
        page: {
          url: "https://calendar.google.com/calendar/u/0/r/agenda",
          html: fixture("calendar-agenda-unreadable.html"),
        },
      });
      expect(calendar.status).toBe("failed");
      expect(runtime.store.listTasks()).toHaveLength(0);
    } finally {
      cleanup();
    }
  });

  it("stores job-related calendar events from schedule-view markup", async () => {
    const { runtime, cleanup } = tempRuntime();
    try {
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
      expect(calendar.skipped).toBe(1);
      expect(
        runtime.store.listTasks().some((task) => task.detail === "Interview with Northwind"),
      ).toBe(true);
    } finally {
      cleanup();
    }
  });
});
