import { describe, expect, it } from "vitest";
import { CalendarConnector } from "../src/connectors/calendar.js";
import { beginGoogleConnect, googleConnectStatus } from "../src/connectors/connect.js";
import { GmailConnector } from "../src/connectors/gmail.js";
import {
  CALENDAR_SCOPE,
  GMAIL_SCOPE,
  exchangeGoogleCode,
  startLoopback,
} from "../src/connectors/google-oauth.js";
import { writeTokens } from "../src/connectors/google-session.js";
import { isCloudProvider, redactionEnabled } from "../src/providers/cloud-redact.js";
import { applySettingsPatch, loadSettings } from "../src/settings.js";
import { normalizeId } from "@jobseeker/core";
import { createApiServer } from "../src/api/server.js";
import { disconnectGoogle } from "../src/connectors/connect.js";
import { tempRuntime } from "./helpers.js";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

describe("slice A review fixes", () => {
  it("follows Gmail pagination and advances the cursor to the last history record", async () => {
    const { runtime, cleanup } = tempRuntime();
    try {
      await writeTokens(runtime.secrets, "gmail", {
        accessToken: "access",
        refreshToken: "refresh",
        expiry: Date.now() + 3600_000,
        scope: GMAIL_SCOPE,
        tokenType: "Bearer",
      });
      runtime.store.setSetting("gmailHistoryId", "100");
      const seen: string[] = [];
      const gmail = new GmailConnector(runtime.store, runtime.secrets, () => "client", (async (
        input: RequestInfo | URL,
      ) => {
        const url = String(input);
        seen.push(url);
        if (url.includes("/profile"))
          return json({ emailAddress: "alex@example.com", historyId: "999" });
        if (url.includes("/history") && !url.includes("pageToken")) {
          return json({
            nextPageToken: "page-2",
            history: [{ id: "110", messagesAdded: [{ message: { id: "msg-a" } }] }],
          });
        }
        if (url.includes("/history")) {
          return json({
            historyId: "999",
            history: [{ id: "130", messagesAdded: [{ message: { id: "msg-b" } }] }],
          });
        }
        return json({
          id: url.includes("msg-b") ? "msg-b" : "msg-a",
          threadId: "thr",
          snippet: "Interview invitation",
          payload: {
            headers: [
              { name: "Subject", value: "Interview invitation" },
              { name: "From", value: "Hiring <hiring@example.com>" },
            ],
            mimeType: "text/html",
            body: {
              data: Buffer.from("<p>Interview <b>tomorrow</b></p>").toString("base64url"),
            },
          },
        });
      }) as typeof fetch);
      const result = await gmail.sync();
      expect(result.stored).toBe(2);
      expect(runtime.store.getSetting("gmailHistoryId")).toBe("130");
      expect(seen.some((url) => url.includes("pageToken=page-2"))).toBe(true);
      const conversation = runtime.store.listConversations()[0];
      expect(conversation).toBeTruthy();
      const message = runtime.store.listMessages(conversation!.id)[0];
      expect(message?.body).toContain("Interview tomorrow");
      expect(message?.body).not.toContain("<b>");
    } finally {
      cleanup();
    }
  });

  it("falls back to a bounded Gmail resync when the history cursor has expired", async () => {
    const { runtime, cleanup } = tempRuntime();
    try {
      await writeTokens(runtime.secrets, "gmail", {
        accessToken: "access",
        refreshToken: "refresh",
        expiry: Date.now() + 3600_000,
        scope: GMAIL_SCOPE,
        tokenType: "Bearer",
      });
      runtime.store.setSetting("gmailHistoryId", "1");
      const gmail = new GmailConnector(runtime.store, runtime.secrets, () => "client", (async (
        input: RequestInfo | URL,
      ) => {
        const url = String(input);
        if (url.includes("/profile"))
          return json({ emailAddress: "alex@example.com", historyId: "200" });
        if (url.includes("/history")) return json({ error: { message: "expired" } }, 404);
        if (url.includes("/messages?")) return json({ messages: [{ id: "msg1" }] });
        return json({
          id: "msg1",
          threadId: "thr1",
          snippet: "Recruiter intro",
          payload: {
            headers: [
              { name: "Subject", value: "Recruiter intro" },
              { name: "From", value: "Alex <alex@example.com>" },
            ],
            body: { data: Buffer.from("Recruiter intro").toString("base64url") },
          },
        });
      }) as typeof fetch);
      const result = await gmail.sync();
      expect(result.stored).toBe(1);
      expect(runtime.store.getSetting("gmailHistoryId")).toBe("200");
      const conversation = runtime.store.listConversations()[0];
      expect(runtime.store.listMessages(conversation!.id)[0]?.direction).toBe("outbound");
    } finally {
      cleanup();
    }
  });

  it("pages Calendar results and resyncs after an invalid sync token", async () => {
    const { runtime, cleanup } = tempRuntime();
    try {
      await writeTokens(runtime.secrets, "calendar", {
        accessToken: "access",
        refreshToken: "refresh",
        expiry: Date.now() + 3600_000,
        scope: CALENDAR_SCOPE,
        tokenType: "Bearer",
      });
      runtime.store.setSetting("calendarSyncToken", "stale");
      let calls = 0;
      const calendar = new CalendarConnector(
        runtime.store,
        runtime.secrets,
        () => "client",
        (async (input: RequestInfo | URL) => {
          const url = String(input);
          calls += 1;
          if (url.includes("syncToken=stale")) return json({ error: { message: "gone" } }, 410);
          if (!url.includes("pageToken")) {
            return json({
              nextPageToken: "cal-2",
              items: [
                {
                  id: "evt-cancel",
                  status: "cancelled",
                  summary: "Cancelled interview",
                },
              ],
            });
          }
          return json({
            nextSyncToken: "sync-fresh",
            items: [
              {
                id: "evt1",
                status: "confirmed",
                summary: "Panel interview",
                start: { dateTime: "2026-12-31T11:30:00+04:00" },
              },
            ],
          });
        }) as typeof fetch,
      );
      const cancelledId = normalizeId("cal_evt-cancel", "task");
      runtime.store.upsertTask({
        id: cancelledId,
        type: "interview",
        status: "open",
        detail: "Cancelled interview",
      });
      const result = await calendar.sync();
      expect(calls).toBeGreaterThan(1);
      expect(result.syncToken).toBe("sync-fresh");
      expect(runtime.store.getTask(cancelledId)?.status).toBe("cancelled");
      expect(runtime.store.listTasks().some((task) => task.detail === "Panel interview")).toBe(
        true,
      );
    } finally {
      cleanup();
    }
  });

  it("ignores a wrong OAuth state and times out a loopback listener", async () => {
    const loopback = await startLoopback(5000);
    const bad = await fetch(`${loopback.redirectUri}?state=wrong&code=abc`);
    expect(bad.status).toBe(400);
    const good = await fetch(
      `${loopback.redirectUri}?state=${encodeURIComponent(loopback.state)}&code=abc`,
    );
    expect(good.status).toBe(200);
    await expect(loopback.waitForCode()).resolves.toBe("abc");
    loopback.close();

    const timed = await startLoopback(40);
    await expect(timed.waitForCode()).rejects.toThrow(/timed out/);
    timed.close();
  });

  it("revokes the Google token on disconnect and sends an optional client secret", async () => {
    const { runtime, cleanup } = tempRuntime();
    try {
      await writeTokens(runtime.secrets, "gmail", {
        accessToken: "access",
        refreshToken: "refresh-token",
        expiry: Date.now() + 3600_000,
        scope: GMAIL_SCOPE,
        tokenType: "Bearer",
      });
      const revoked: string[] = [];
      await disconnectGoogle(runtime.secrets, "gmail", (async (input: RequestInfo | URL) => {
        revoked.push(String(input));
        return new Response("{}", { status: 200 });
      }) as typeof fetch);
      expect(revoked.some((url) => url.includes("oauth2.googleapis.com/revoke"))).toBe(true);
      expect(revoked.some((url) => url.includes("refresh-token"))).toBe(true);
      expect(await runtime.secrets.get("oauth:gmail")).toBeNull();

      let body = "";
      await exchangeGoogleCode(
        {
          clientId: "client",
          clientSecret: "secret-from-keychain",
          code: "code",
          redirectUri: "http://127.0.0.1:9/oauth/callback",
          verifier: "verifier",
        },
        (async (_input: RequestInfo | URL, init?: RequestInit) => {
          body = String(init?.body ?? "");
          return new Response(
            JSON.stringify({
              access_token: "a",
              refresh_token: "r",
              scope: GMAIL_SCOPE,
              expires_in: 3600,
            }),
            { status: 200 },
          );
        }) as typeof fetch,
      );
      expect(body).toContain("client_secret=secret-from-keychain");
    } finally {
      cleanup();
    }
  });

  it("keeps only one in-flight connect per connector", async () => {
    const { runtime, cleanup } = tempRuntime();
    try {
      const first = await beginGoogleConnect({
        connector: "gmail",
        clientId: "client",
        secrets: runtime.secrets,
        timeoutMs: 5000,
      });
      const second = await beginGoogleConnect({
        connector: "gmail",
        clientId: "client",
        secrets: runtime.secrets,
        timeoutMs: 5000,
      });
      expect(second.authUrl).not.toBe(first.authUrl);
      await new Promise((resolve) => setTimeout(resolve, 30));
      expect(googleConnectStatus("gmail").status).toBe("waiting");
      expect(googleConnectStatus("gmail")).not.toMatchObject({ status: "error" });
      await disconnectGoogle(
        runtime.secrets,
        "gmail",
        async () => new Response("{}", { status: 200 }),
      );
    } finally {
      cleanup();
    }
  });

  it("treats a loopback compatible endpoint as cloud unless it is marked local", () => {
    const { runtime, cleanup } = tempRuntime();
    try {
      const settings = loadSettings(runtime.store);
      expect(isCloudProvider(settings, "openai-compatible")).toBe(true);
      expect(redactionEnabled(settings, "openai-compatible")).toBe(true);
      const local = applySettingsPatch(runtime.store, {
        providers: {
          "openai-compatible": { enabled: true, baseUrl: "http://127.0.0.1:1234/v1", local: true },
        },
      });
      expect(isCloudProvider(local, "openai-compatible")).toBe(false);
      expect(isCloudProvider(settings, "ollama")).toBe(false);
      const remoteOllama = applySettingsPatch(runtime.store, {
        providers: { ollama: { enabled: true, baseUrl: "https://ollama.example.com/v1" } },
      });
      expect(isCloudProvider(remoteOllama, "ollama")).toBe(true);
      expect(redactionEnabled(remoteOllama, "ollama")).toBe(true);
      const remoteStudio = applySettingsPatch(runtime.store, {
        providers: { lmstudio: { enabled: true, baseUrl: "http://192.168.1.20:1234/v1" } },
      });
      expect(isCloudProvider(remoteStudio, "lmstudio")).toBe(true);
      const loopbackStudio = applySettingsPatch(runtime.store, {
        providers: { lmstudio: { enabled: true, baseUrl: "http://localhost:1234/v1" } },
      });
      expect(isCloudProvider(loopbackStudio, "lmstudio")).toBe(false);
      applySettingsPatch(runtime.store, { redactionAck: { anthropic: true } } as never);
      expect(loadSettings(runtime.store).redactionAck.anthropic).toBeUndefined();
    } finally {
      cleanup();
    }
  });

  it("returns 4xx when connect has no client id or sync is not connected", async () => {
    const { runtime, cleanup } = tempRuntime();
    const server = createApiServer(runtime);
    try {
      await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
      const address = server.address();
      if (!address || typeof address === "string") throw new Error("no port");
      const base = `http://127.0.0.1:${address.port}`;
      const auth = { authorization: `Bearer ${runtime.token}` };
      const connect = await fetch(`${base}/v1/connectors/gmail/connect`, {
        method: "POST",
        headers: auth,
      });
      expect(connect.status).toBe(400);
      applySettingsPatch(runtime.store, { googleClientId: "client" });
      const sync = await fetch(`${base}/v1/connectors/gmail/sync`, {
        method: "POST",
        headers: auth,
      });
      expect(sync.status).toBe(200);
      expect(await sync.json()).toMatchObject({ status: "skipped" });
      const ack = await fetch(`${base}/v1/settings`, {
        method: "PUT",
        headers: { ...auth, "content-type": "application/json" },
        body: JSON.stringify({ redactionAck: { anthropic: true } }),
      });
      expect(ack.status).toBe(200);
      expect(loadSettings(runtime.store).redactionAck.anthropic).toBeUndefined();
      applySettingsPatch(runtime.store, {
        taskModels: {
          cvFit: { provider: "anthropic", model: "claude", tier: "strong" },
          morningBrief: { provider: "openai", model: "gpt", tier: "fast" },
        },
      });
      const preview = await fetch(`${base}/v1/redaction/preview`, { headers: auth });
      const payload = (await preview.json()) as {
        providers: Array<{ provider: string; required: boolean }>;
      };
      expect(payload.providers.map((item) => item.provider).sort()).toEqual([
        "anthropic",
        "openai",
      ]);
      expect(payload.providers.every((item) => item.required)).toBe(true);
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
      cleanup();
    }
  });
});
