import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { CalendarConnector } from "../src/connectors/calendar.js";
import { parseMailbox } from "../src/connectors/classify.js";
import { GmailConnector } from "../src/connectors/gmail.js";
import {
  CALENDAR_SCOPE,
  GMAIL_SCOPE,
  createPkce,
  exchangeGoogleCode,
  googleAuthUrl,
} from "../src/connectors/google-oauth.js";
import { writeTokens } from "../src/connectors/google-session.js";
import { tempRuntime } from "./helpers.js";

const fixtures = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures");

function fixture(name: string): unknown {
  return JSON.parse(fs.readFileSync(path.join(fixtures, name), "utf8"));
}

function fakeFetch(routes: Record<string, unknown>): typeof fetch {
  return (async (input: RequestInfo | URL) => {
    const url = String(input);
    const match = Object.keys(routes).find((key) => url.includes(key));
    if (!match) {
      return new Response(JSON.stringify({ error: { message: `no fixture for ${url}` } }), {
        status: 404,
      });
    }
    return new Response(JSON.stringify(routes[match]), { status: 200 });
  }) as typeof fetch;
}

describe("Google OAuth", () => {
  it("builds a PKCE loopback URL with a read-only scope", () => {
    const pkce = createPkce();
    expect(pkce.challenge).not.toBe(pkce.verifier);
    const url = new URL(
      googleAuthUrl({
        clientId: "client-fixture",
        redirectUri: "http://127.0.0.1:8765/oauth/callback",
        scope: GMAIL_SCOPE,
        state: "abc",
        challenge: pkce.challenge,
      }),
    );
    expect(url.hostname).toBe("accounts.google.com");
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("scope")).toBe(GMAIL_SCOPE);
    expect(url.searchParams.get("redirect_uri")).toMatch(/^http:\/\/127\.0\.0\.1:/);
  });

  it("rejects a token response that includes a write scope", async () => {
    await expect(
      exchangeGoogleCode(
        {
          clientId: "client-fixture",
          code: "code",
          redirectUri: "http://127.0.0.1:9/oauth/callback",
          verifier: "verifier",
        },
        fakeFetch({
          "oauth2.googleapis.com/token": {
            access_token: "a",
            refresh_token: "r",
            scope: "https://www.googleapis.com/auth/gmail.send",
          },
        }),
      ),
    ).rejects.toThrow(/read-only/);
  });
});

describe("mailbox parsing", () => {
  it("keeps a supplied display name and does not invent one from the address", () => {
    expect(parseMailbox("Sarah Chen <sarah.chen@aegis.example>")).toEqual({
      email: "sarah.chen@aegis.example",
      name: "Sarah Chen",
    });
    expect(parseMailbox("friend@example.com")).toEqual({
      email: "friend@example.com",
      name: null,
    });
  });
});

describe("Gmail and Calendar fixture sync", () => {
  it("stores job-related Gmail threads and skips private mail", async () => {
    const { runtime, cleanup } = tempRuntime();
    try {
      await writeTokens(runtime.secrets, "gmail", {
        accessToken: "access-fixture",
        refreshToken: "refresh-fixture",
        expiry: Date.now() + 3600_000,
        scope: GMAIL_SCOPE,
        tokenType: "Bearer",
      });
      const gmail = new GmailConnector(
        runtime.store,
        runtime.secrets,
        () => "client-fixture",
        fakeFetch({
          "/users/me/messages/msg1": fixture("gmail-message-msg1.json"),
          "/users/me/messages?": fixture("gmail-messages.json"),
          "/users/me/profile": fixture("gmail-profile.json"),
        }),
      );
      const first = await gmail.sync();
      expect(first.stored).toBe(1);
      expect(runtime.store.listConversations()).toHaveLength(1);
      expect(runtime.store.listContacts()[0]?.name).toBe("Sarah Chen");
      expect(runtime.store.getSetting("gmailHistoryId")).toBe("100");

      const incremental = new GmailConnector(
        runtime.store,
        runtime.secrets,
        () => "client-fixture",
        fakeFetch({
          "/users/me/history": fixture("gmail-history.json"),
          "/users/me/messages/msg2": fixture("gmail-message-msg2.json"),
          "/users/me/profile": { historyId: "140" },
        }),
      );
      const second = await incremental.sync();
      expect(second.stored).toBe(0);
      expect(second.skipped).toBe(1);
      expect(runtime.store.listConversations()).toHaveLength(1);
      expect(runtime.store.getSetting("gmailHistoryId")).toBe("120");
    } finally {
      cleanup();
    }
  });

  it("stores interview events and ignores unrelated calendar items", async () => {
    const { runtime, cleanup } = tempRuntime();
    try {
      await writeTokens(runtime.secrets, "calendar", {
        accessToken: "access-fixture",
        refreshToken: "refresh-fixture",
        expiry: Date.now() + 3600_000,
        scope: CALENDAR_SCOPE,
        tokenType: "Bearer",
      });
      const calendar = new CalendarConnector(
        runtime.store,
        runtime.secrets,
        () => "client-fixture",
        fakeFetch({
          "/calendars/primary/events": fixture("calendar-events.json"),
        }),
      );
      const result = await calendar.sync();
      expect(result.stored).toBe(1);
      expect(result.skipped).toBe(1);
      expect(runtime.store.listTasks().some((task) => task.type === "interview")).toBe(true);
      expect(runtime.store.getSetting("calendarSyncToken")).toBe("sync-2");
      expect(runtime.store.listContacts()[0]?.name).toBe("Northwind Hiring");
    } finally {
      cleanup();
    }
  });

  it("keeps a Gmail backfill cursor and does not save historyId until the window is imported", async () => {
    const { runtime, cleanup } = tempRuntime();
    try {
      await writeTokens(runtime.secrets, "gmail", {
        accessToken: "access-fixture",
        refreshToken: "refresh-fixture",
        expiry: Date.now() + 3600_000,
        scope: GMAIL_SCOPE,
        tokenType: "Bearer",
      });
      const message = (id: string) => ({
        id,
        threadId: `thr-${id}`,
        snippet: "Interview invitation",
        payload: {
          headers: [
            { name: "Subject", value: "Interview invitation" },
            { name: "From", value: "Hiring <hiring@example.com>" },
          ],
          body: { data: Buffer.from("Interview invitation").toString("base64url") },
        },
      });
      const fetchImpl = (async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("/profile")) {
          return new Response(
            JSON.stringify({ emailAddress: "alex@example.com", historyId: "500" }),
            {
              status: 200,
            },
          );
        }
        if (url.includes("/messages?") && !url.includes("pageToken")) {
          return new Response(
            JSON.stringify({ messages: [{ id: "old1" }], nextPageToken: "page-2" }),
            { status: 200 },
          );
        }
        if (url.includes("pageToken=page-2")) {
          return new Response(JSON.stringify({ messages: [{ id: "old2" }] }), { status: 200 });
        }
        if (url.includes("/messages/old1"))
          return new Response(JSON.stringify(message("old1")), { status: 200 });
        if (url.includes("/messages/old2"))
          return new Response(JSON.stringify(message("old2")), { status: 200 });
        return new Response(JSON.stringify({ error: { message: url } }), { status: 404 });
      }) as typeof fetch;
      const gmail = new GmailConnector(
        runtime.store,
        runtime.secrets,
        () => "client-fixture",
        fetchImpl,
      );
      const first = await gmail.sync();
      expect(first.stored).toBe(1);
      expect(runtime.store.getSetting("gmailHistoryId") ?? "").toBe("");
      expect(runtime.store.getSetting("gmailBackfillPageToken")).toBe("page-2");
      expect(runtime.store.getSetting("gmailHistoryId") ?? "").toBe("");
      const second = await gmail.sync();
      expect(second.stored).toBe(1);
      expect(runtime.store.getSetting("gmailBackfillPageToken") ?? "").toBe("");
      expect(runtime.store.getSetting("gmailHistoryId")).toBe("500");
      expect(runtime.store.listConversations()).toHaveLength(2);
    } finally {
      cleanup();
    }
  });

  it("deletes the keychain token on disconnect", async () => {
    const { runtime, cleanup } = tempRuntime();
    try {
      await writeTokens(runtime.secrets, "gmail", {
        accessToken: "access-fixture",
        refreshToken: "refresh-fixture",
        expiry: Date.now() + 3600_000,
        scope: GMAIL_SCOPE,
        tokenType: "Bearer",
      });
      const { disconnectGoogle } = await import("../src/connectors/connect.js");
      await disconnectGoogle(
        runtime.secrets,
        "gmail",
        async () => new Response("{}", { status: 200 }),
      );
      expect(await runtime.secrets.get("oauth:gmail")).toBeNull();
    } finally {
      cleanup();
    }
  });
});
