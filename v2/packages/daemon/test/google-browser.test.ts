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

  it("reports a layout failure when a Gmail row keeps the sender but loses subject and snippet markup", () => {
    const parsed = parseGmailInbox(
      fixture("gmail-inbox-sender-only.html"),
      "https://mail.google.com/mail/u/0/#inbox",
    );
    expect(parsed.state).toBe("layout");
    expect(parsed.rows).toHaveLength(0);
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

  it("keeps Calendar titles that contain commas, weekdays, months, or all-day metadata", async () => {
    const parsed = parseCalendarAgenda(
      fixture("calendar-agenda-titles.html"),
      "https://calendar.google.com/calendar/u/0/r/agenda",
    );
    expect(parsed.state).toBe("ok");
    expect(parsed.rows.map((row) => row.title)).toEqual([
      "Monday interview with Northwind",
      "Interview with Northwind (March)",
      "Northwind Security, Technical interview",
      "Interview with Northwind",
    ]);
    expect(parsed.rows[0]?.when).toBe("2027-01-04T10:00:00");
    expect(parsed.rows[1]?.when?.startsWith("2027-03-02")).toBe(true);
    expect(parsed.rows[2]?.when).toBe("2027-01-05T10:00:00");
    expect(parsed.rows[3]?.when).toBe("2027-01-05");

    const { runtime, cleanup } = tempRuntime();
    try {
      const calendar = await checkCalendarBrowser({
        store: runtime.store,
        profileDir: runtime.paths.browserProfileDir,
        page: {
          url: "https://calendar.google.com/calendar/u/0/r/agenda",
          html: fixture("calendar-agenda-titles.html"),
        },
      });
      expect(calendar.status).toBe("ok");
      expect(calendar.stored).toBe(4);
      expect(
        runtime.store
          .listTasks()
          .map((task) => task.detail)
          .sort(),
      ).toEqual([
        "Interview with Northwind",
        "Interview with Northwind (March)",
        "Monday interview with Northwind",
        "Northwind Security, Technical interview",
      ]);
    } finally {
      cleanup();
    }
  });

  it("reads a comma-separated Calendar title from the accessible label when the chip has no title element", () => {
    const html = `<div data-eventid="label-only" data-eventchip="" aria-label="Northwind Security, Technical interview, 10:00 to 11:00, Tuesday, January 5, 2027"><div>10:00 – 11:00</div></div>`;
    const parsed = parseCalendarAgenda(html, "https://calendar.google.com/calendar/u/0/r/agenda");
    expect(parsed.state).toBe("ok");
    expect(parsed.rows[0]?.title).toBe("Northwind Security, Technical interview");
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
