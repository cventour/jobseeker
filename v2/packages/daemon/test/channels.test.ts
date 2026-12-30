import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { checkLinkedInMessages, checkWhatsAppDigest } from "../src/channels/check.js";
import { parseLinkedInInbox } from "../src/channels/linkedin-messages.js";
import { parseWhatsAppChatList, parseWhatsAppExport } from "../src/channels/whatsapp.js";
import { applySettingsPatch } from "../src/settings.js";
import { runDaily } from "../src/workflows/daily-run.js";
import { tempRuntime } from "./helpers.js";

const fixtures = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures");
const read = (name: string) => fs.readFileSync(path.join(fixtures, name), "utf8");

describe("read-only chat checks", () => {
  it("reads LinkedIn inbox previews and matches a tracked person", async () => {
    const parsed = parseLinkedInInbox(read("linkedin-inbox.html"));
    expect(parsed.state).toBe("ok");
    expect(parsed.threads.map((thread) => thread.name)).toEqual(["Priya Shah", "Alex Recruiter"]);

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
      expect(runtime.store.listConversations()[0]?.channel).toBe("linkedin");
    } finally {
      cleanup();
    }
  });

  it("fails soft on a LinkedIn login wall and a changed layout", () => {
    expect(
      parseLinkedInInbox(read("linkedin-login.html"), "https://www.linkedin.com/login").state,
    ).toBe("login");
    expect(parseLinkedInInbox(read("linkedin-layout-changed.html")).state).toBe("layout");
  });

  it("reads WhatsApp only after consent and ignores unselected chats", async () => {
    const parsed = parseWhatsAppChatList(read("whatsapp-chats.html"));
    expect(parsed.chats.map((chat) => chat.name)).toEqual(["Priya Shah", "Family group"]);
    expect(parseWhatsAppChatList(read("whatsapp-login.html")).state).toBe("login");
    expect(parseWhatsAppChatList(read("whatsapp-layout-changed.html")).state).toBe("layout");

    const exportText = read("WhatsApp Chat with Priya Shah.txt");
    expect(parseWhatsAppExport(exportText, "Priya Shah")).toHaveLength(2);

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
      const { loadSettings } = await import("../src/settings.js");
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
