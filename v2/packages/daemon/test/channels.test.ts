import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { createApiServer } from "../src/api/server.js";
import {
  CHANNEL_LIST_URLS,
  checkLinkedInMessages,
  checkWhatsAppDigest,
  isThreadOrChatUrl,
} from "../src/channels/check.js";
import { parseLinkedInInbox } from "../src/channels/linkedin-messages.js";
import { parseWhatsAppChatList, parseWhatsAppExport } from "../src/channels/whatsapp.js";
import { unmatchedThreads } from "../src/people.js";
import { applySettingsPatch, loadSettings } from "../src/settings.js";
import { runMorningBrief } from "../src/workflows/morning-brief.js";
import { runDaily } from "../src/workflows/daily-run.js";
import { tempRuntime } from "./helpers.js";

const fixtures = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures");
const read = (name: string) => fs.readFileSync(path.join(fixtures, name), "utf8");

async function listen(server: ReturnType<typeof createApiServer>): Promise<number> {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("no port");
  return address.port;
}

describe("read-only chat checks", () => {
  it("reads nested LinkedIn inbox markup without aria-label fallbacks", () => {
    const parsed = parseLinkedInInbox(read("linkedin-inbox.html"));
    expect(parsed.state).toBe("ok");
    expect(parsed.threads.map((thread) => thread.name)).toEqual(["Priya Shah", "Alex Recruiter"]);
    expect(parsed.threads[0]?.preview).toContain("security architect role");
    expect(parsed.threads[1]?.preview).toContain("Northwind");
    expect(parsed.threads.every((thread) => !/^Open conversation with/i.test(thread.name))).toBe(
      true,
    );
  });

  it("fails soft on a LinkedIn login wall and a changed layout", () => {
    expect(
      parseLinkedInInbox(read("linkedin-login.html"), "https://www.linkedin.com/login").state,
    ).toBe("login");
    expect(parseLinkedInInbox(read("linkedin-layout-changed.html")).state).toBe("layout");
    expect(parseLinkedInInbox(read("linkedin-empty-names.html")).state).toBe("layout");
  });

  it("reads LinkedIn inbox previews and matches a tracked person", async () => {
    const { runtime, cleanup } = tempRuntime();
    try {
      runtime.store.upsertContact({ name: "Priya Shah", email: "priya@example.com" });
      const result = await checkLinkedInMessages({
        store: runtime.store,
        profileDir: runtime.paths.browserProfileDir,
        page: { url: "https://www.linkedin.com/messaging/", html: read("linkedin-inbox.html") },
      });
      expect(result.status).toBe("ok");
      expect(result.matched).toBe(1);
      const priya = runtime.store.listConversations().find((row) => row.subject === "Priya Shah");
      expect(priya?.channel).toBe("linkedin");
      expect(priya?.contact_id).toBeTruthy();
    } finally {
      cleanup();
    }
  });

  it("keeps unmatched LinkedIn threads locally and out of the cloud brief", async () => {
    const { runtime, cleanup } = tempRuntime();
    try {
      await checkLinkedInMessages({
        store: runtime.store,
        profileDir: runtime.paths.browserProfileDir,
        page: { url: "https://www.linkedin.com/messaging/", html: read("linkedin-inbox.html") },
      });
      const unmatched = unmatchedThreads(runtime.store);
      expect(unmatched.map((thread) => thread.subject).sort()).toEqual([
        "Alex Recruiter",
        "Priya Shah",
      ]);
      expect(runtime.store.listConversations().every((row) => row.contact_id == null)).toBe(true);

      const brief = await runMorningBrief(
        runtime.store,
        runtime.registry,
        loadSettings(runtime.store),
        {
          recordRun: false,
        },
      );
      const packed = JSON.stringify(brief);
      expect(packed).not.toContain("Priya Shah");
      expect(packed).not.toContain("Alex Recruiter");
    } finally {
      cleanup();
    }
  });

  it("reads WhatsApp grid rows, rtl previews, and only consented chats", async () => {
    const parsed = parseWhatsAppChatList(read("whatsapp-chats.html"));
    expect(parsed.state).toBe("ok");
    expect(parsed.chats.map((chat) => chat.name)).toEqual(["Priya Shah", "Family group"]);
    expect(parsed.chats[0]?.preview).toContain("updated CV");
    expect(parsed.chats[1]?.preview).toContain("Dinner at 8");
    expect(parseWhatsAppChatList(read("whatsapp-login.html")).state).toBe("login");
    expect(parseWhatsAppChatList(read("whatsapp-layout-changed.html")).state).toBe("layout");

    const exportText = read("WhatsApp Chat with Priya Shah.txt");
    const exported = parseWhatsAppExport(exportText, "Priya Shah");
    expect(exported).toHaveLength(3);
    expect(exported[0]?.body).toContain("This second line continues the same Android message.");

    const { runtime, cleanup } = tempRuntime();
    try {
      const skipped = await checkWhatsAppDigest({
        store: runtime.store,
        settings: applySettingsPatch(runtime.store, {}),
        profileDir: runtime.paths.browserProfileDir,
        page: { url: "https://web.whatsapp.com/", html: read("whatsapp-chats.html") },
      });
      expect(skipped.status).toBe("skipped");

      applySettingsPatch(runtime.store, {
        whatsappDigestEnabled: true,
        whatsappChats: ["Priya Shah"],
        whatsappConsentAt: "2026-12-30T00:00:00.000Z",
      });
      const result = await checkWhatsAppDigest({
        store: runtime.store,
        settings: loadSettings(runtime.store),
        profileDir: runtime.paths.browserProfileDir,
        page: { url: "https://web.whatsapp.com/", html: read("whatsapp-chats.html") },
      });
      expect(result.status).toBe("ok");
      expect(result.stored).toBe(1);
      expect(runtime.store.listConversations().map((row) => row.subject)).toEqual(["Priya Shah"]);
    } finally {
      cleanup();
    }
  });

  it("stores the last export messages, marks the owner's lines outbound, and uses message time", async () => {
    const exportDir = fs.mkdtempSync(path.join(os.tmpdir(), "wa-export-"));
    fs.copyFileSync(
      path.join(fixtures, "WhatsApp Chat with Priya Shah.txt"),
      path.join(exportDir, "WhatsApp Chat with Priya Shah.txt"),
    );
    const { runtime, cleanup } = tempRuntime();
    try {
      runtime.store.setProfile({ display_name: "Christos" });
      applySettingsPatch(runtime.store, {
        displayName: "Christos",
        whatsappDigestEnabled: true,
        whatsappChats: ["Priya Shah"],
        whatsappConsentAt: "2026-12-30T00:00:00.000Z",
        whatsappExportDir: exportDir,
      });
      const result = await checkWhatsAppDigest({
        store: runtime.store,
        settings: loadSettings(runtime.store),
        profileDir: runtime.paths.browserProfileDir,
      });
      expect(result.status).toBe("ok");
      const conversation = runtime.store.listConversations()[0];
      expect(conversation?.last_message_at).toMatch(/^2026-12-30T09:18/);
      const messages = runtime.store.listMessages(conversation!.id);
      expect(messages).toHaveLength(3);
      expect(messages.find((message) => message.from_addr === "Christos")?.direction).toBe(
        "outbound",
      );
      expect(messages.find((message) => message.from_addr === "Priya Shah")?.direction).toBe(
        "inbound",
      );
    } finally {
      cleanup();
      fs.rmSync(exportDir, { recursive: true, force: true });
    }
  });

  it("refuses a relative export folder and a symlink that leaves it", async () => {
    const exportDir = fs.mkdtempSync(path.join(os.tmpdir(), "wa-export-"));
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), "wa-outside-"));
    fs.writeFileSync(
      path.join(outside, "WhatsApp Chat with Secret.txt"),
      "30/12/2026, 09:00 - Eve: hi\n",
    );
    fs.symlinkSync(
      path.join(outside, "WhatsApp Chat with Secret.txt"),
      path.join(exportDir, "WhatsApp Chat with Secret.txt"),
    );
    const { runtime, cleanup } = tempRuntime();
    try {
      applySettingsPatch(runtime.store, {
        whatsappDigestEnabled: true,
        whatsappChats: ["Secret"],
        whatsappConsentAt: "2026-12-30T00:00:00.000Z",
        whatsappExportDir: "relative-exports",
      });
      const relative = await checkWhatsAppDigest({
        store: runtime.store,
        settings: loadSettings(runtime.store),
        profileDir: runtime.paths.browserProfileDir,
      });
      expect(relative.status).toBe("failed");

      applySettingsPatch(runtime.store, { whatsappExportDir: exportDir });
      const escaped = await checkWhatsAppDigest({
        store: runtime.store,
        settings: loadSettings(runtime.store),
        profileDir: runtime.paths.browserProfileDir,
      });
      expect(escaped.status).toBe("ok");
      expect(escaped.stored).toBe(0);
      expect(runtime.store.listConversations()).toHaveLength(0);
    } finally {
      cleanup();
      fs.rmSync(exportDir, { recursive: true, force: true });
      fs.rmSync(outside, { recursive: true, force: true });
    }
  });

  it("does not match a role on an empty company or a partial word", async () => {
    const { runtime, cleanup } = tempRuntime();
    try {
      runtime.store.upsertRole({
        company_name: "",
        title: "Go",
        status: "proposed",
      });
      runtime.store.upsertRole({
        company_name: "Northwind",
        title: "Security architect",
        status: "proposed",
      });
      await checkLinkedInMessages({
        store: runtime.store,
        profileDir: runtime.paths.browserProfileDir,
        page: {
          url: "https://www.linkedin.com/messaging/",
          html: `<!doctype html><ul>
            <li class="msg-conversation-listitem">
              <h3 class="msg-conversation-card__participant-names"><span>Sam</span></h3>
              <p class="msg-conversation-card__message-snippet"><span>Going to the north wing later.</span></p>
            </li>
          </ul>`,
        },
      });
      const conversation = runtime.store.listConversations()[0];
      const summary = runtime.store.listMessages(conversation!.id)[0]?.summary ?? "";
      expect(summary).not.toMatch(/Northwind/);
    } finally {
      cleanup();
    }
  });

  it("never navigates into a chat or thread URL", () => {
    expect(CHANNEL_LIST_URLS.linkedin).toBe("https://www.linkedin.com/messaging/");
    expect(CHANNEL_LIST_URLS.whatsapp).toBe("https://web.whatsapp.com/");
    expect(isThreadOrChatUrl(CHANNEL_LIST_URLS.linkedin)).toBe(false);
    expect(isThreadOrChatUrl(CHANNEL_LIST_URLS.whatsapp)).toBe(false);
    expect(isThreadOrChatUrl("https://www.linkedin.com/messaging/thread/2-abc123/")).toBe(true);
    const source = fs.readFileSync(
      path.join(path.dirname(fileURLToPath(import.meta.url)), "../src/channels/check.ts"),
      "utf8",
    );
    expect(source).not.toMatch(/page\.click\(/);
    expect(source).not.toMatch(/\.click\(/);
    expect(source).toMatch(/WebSocket/);
    expect(source).toContain("CHANNEL_LIST_URLS.linkedin");
    expect(source).toContain("CHANNEL_LIST_URLS.whatsapp");
  });

  it("rejects WhatsApp consent fields on PUT /v1/settings and can clear consent", async () => {
    const { runtime, cleanup } = tempRuntime();
    const server = createApiServer(runtime);
    const port = await listen(server);
    try {
      const rejected = await fetch(`http://127.0.0.1:${port}/v1/settings`, {
        method: "PUT",
        headers: {
          authorization: `Bearer ${runtime.token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          whatsappDigestEnabled: true,
          whatsappChats: ["Priya Shah"],
          whatsappConsentAt: "2026-12-30T00:00:00.000Z",
        }),
      });
      expect(rejected.status).toBe(400);

      const consented = await fetch(`http://127.0.0.1:${port}/v1/channels/whatsapp/consent`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${runtime.token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ chats: ["Priya Shah"] }),
      });
      expect(consented.status).toBe(200);
      expect(loadSettings(runtime.store).whatsappDigestEnabled).toBe(true);

      const cleared = await fetch(`http://127.0.0.1:${port}/v1/channels/whatsapp/disable`, {
        method: "POST",
        headers: { authorization: `Bearer ${runtime.token}` },
      });
      expect(cleared.status).toBe(200);
      const settings = loadSettings(runtime.store);
      expect(settings.whatsappDigestEnabled).toBe(false);
      expect(settings.whatsappChats).toEqual([]);
      expect(settings.whatsappConsentAt).toBe("");
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve())),
      );
      cleanup();
    }
  });

  it("lets the People API attach an unmatched thread", async () => {
    const { runtime, cleanup } = tempRuntime();
    const server = createApiServer(runtime);
    const port = await listen(server);
    try {
      await checkLinkedInMessages({
        store: runtime.store,
        profileDir: runtime.paths.browserProfileDir,
        page: { url: "https://www.linkedin.com/messaging/", html: read("linkedin-inbox.html") },
      });
      const contact = runtime.store.upsertContact({ name: "Priya Shah" });
      const listed = await fetch(`http://127.0.0.1:${port}/v1/people`, {
        headers: { authorization: `Bearer ${runtime.token}` },
      });
      const payload = (await listed.json()) as {
        unmatched: Array<{ id: string; subject: string }>;
      };
      const thread = payload.unmatched.find((item) => item.subject === "Priya Shah");
      expect(thread).toBeTruthy();
      const attached = await fetch(`http://127.0.0.1:${port}/v1/people/unmatched/attach`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${runtime.token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ conversationId: thread!.id, contactId: contact.id }),
      });
      expect(attached.status).toBe(200);
      expect(
        runtime.store.listConversations().find((row) => row.id === thread!.id)?.contact_id,
      ).toBe(contact.id);
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve())),
      );
      cleanup();
    }
  });

  it("keeps the daily run going when a channel check fails", async () => {
    const { runtime, cleanup } = tempRuntime();
    try {
      const receipt = await runDaily({
        store: runtime.store,
        secrets: runtime.secrets,
        gate: runtime.gate,
        registry: runtime.registry,
        profileDir: runtime.paths.browserProfileDir,
        sweep: async () => ({ stored: 0, skipped: 0, roles: [], errors: [] }),
      });
      expect(receipt.steps.find((step) => step.id === "linkedin")?.status).toBe("skipped");
      expect(receipt.steps.find((step) => step.id === "whatsapp")?.status).toBe("skipped");
      expect(receipt.steps.find((step) => step.id === "brief")?.status).toBe("ok");
      expect(receipt.sent).toBe(0);
    } finally {
      cleanup();
    }
  });
});
