import { describe, expect, it } from "vitest";
import { SettingsPatchSchema } from "@jobseeker/core";
import { createApiServer } from "../src/api/server.js";
import { seedSample } from "../src/seed/sample.js";
import { todayView } from "../src/views.js";
import { tempRuntime } from "./helpers.js";

async function listen(server: ReturnType<typeof createApiServer>): Promise<number> {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("no port");
  return address.port;
}

describe("round 5 API validation", () => {
  it("rejects an invalid IANA timezone", () => {
    const parsed = SettingsPatchSchema.safeParse({ timezone: "Not/AZone" });
    expect(parsed.success).toBe(false);
    expect(SettingsPatchSchema.safeParse({ timezone: "Asia/Dubai" }).success).toBe(true);
  });

  it("returns 400 for a null snooze body and for a non-string until value", async () => {
    const { runtime, cleanup } = tempRuntime();
    const server = createApiServer(runtime);
    const port = await listen(server);
    try {
      seedSample(runtime.store);
      const headers = {
        authorization: `Bearer ${runtime.token}`,
        "content-type": "application/json",
      };
      const nullBody = await fetch(`http://127.0.0.1:${port}/v1/tasks/appr_aegis/snooze`, {
        method: "POST",
        headers,
        body: "null",
      });
      expect(nullBody.status).toBe(400);
      expect(runtime.store.getTask("task_followup_aegis")?.status).toBe("open");

      const numeric = await fetch(`http://127.0.0.1:${port}/v1/tasks/appr_aegis/snooze`, {
        method: "POST",
        headers,
        body: JSON.stringify({ until: 20270101 }),
      });
      expect(numeric.status).toBe(400);
      expect(runtime.store.getTask("task_followup_aegis")?.status).toBe("open");
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve())),
      );
      cleanup();
    }
  });

  it("returns settings without reading provider keys, and serves key status separately", async () => {
    const { runtime, cleanup } = tempRuntime();
    let reads = 0;
    const original = runtime.secrets.get.bind(runtime.secrets);
    runtime.secrets.get = async (account) => {
      reads += 1;
      return original(account);
    };
    const server = createApiServer(runtime);
    const port = await listen(server);
    try {
      const settings = await fetch(`http://127.0.0.1:${port}/v1/settings`, {
        headers: { authorization: `Bearer ${runtime.token}` },
      });
      expect(settings.status).toBe(200);
      const body = (await settings.json()) as { settings?: unknown; keysPresent?: unknown };
      expect(body.settings).toBeTruthy();
      expect(body.keysPresent).toBeUndefined();
      expect(reads).toBe(0);

      const keys = await fetch(`http://127.0.0.1:${port}/v1/settings/keys`, {
        headers: { authorization: `Bearer ${runtime.token}` },
      });
      expect(keys.status).toBe(200);
      const keyBody = (await keys.json()) as { keysPresent: Record<string, boolean> };
      expect(keyBody.keysPresent.anthropic).toBe(false);
      expect(reads).toBeGreaterThan(0);
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve())),
      );
      cleanup();
    }
  });

  it("restores a follow-up that an older snooze removed from the saved brief", async () => {
    const { runtime, cleanup } = tempRuntime();
    try {
      seedSample(runtime.store);
      const brief = JSON.parse(runtime.store.getSetting("lastBrief") ?? "{}") as {
        needsYou: Array<{ relatedId?: string; title?: string }>;
        comingUp: Array<{ title?: string }>;
      };
      brief.needsYou = brief.needsYou.filter((item) => item.relatedId !== "appr_aegis");
      brief.comingUp = brief.comingUp.filter(
        (item) => item.title !== "Follow up with Aegis Networks",
      );
      runtime.store.setSetting("lastBrief", JSON.stringify(brief));
      runtime.store.upsertTask({
        ...runtime.store.getTask("task_followup_aegis")!,
        status: "snoozed",
        snoozed_until: "2020-01-01",
      });

      const today = todayView(runtime.store);
      expect(runtime.store.getTask("task_followup_aegis")?.status).toBe("open");
      expect(
        today.brief.needsYou.some(
          (item: { relatedId?: string }) => item.relatedId === "appr_aegis",
        ),
      ).toBe(true);
      expect(runtime.store.getSetting("migration:strippedFollowups")).toBe("1");

      const later = JSON.parse(runtime.store.getSetting("lastBrief") ?? "{}") as {
        needsYou: Array<{ relatedId?: string }>;
      };
      later.needsYou = later.needsYou.filter((item) => item.relatedId !== "appr_aegis");
      runtime.store.setSetting("lastBrief", JSON.stringify(later));
      const afterLaterBrief = todayView(runtime.store);
      expect(
        afterLaterBrief.brief.needsYou.some(
          (item: { relatedId?: string }) => item.relatedId === "appr_aegis",
        ),
      ).toBe(false);
    } finally {
      cleanup();
    }
  });

  it("restores a stripped follow-up whose approval was edited", () => {
    const { runtime, cleanup } = tempRuntime();
    try {
      seedSample(runtime.store);
      const brief = JSON.parse(runtime.store.getSetting("lastBrief") ?? "{}") as {
        needsYou: Array<{ relatedId?: string }>;
      };
      brief.needsYou = brief.needsYou.filter((item) => item.relatedId !== "appr_aegis");
      runtime.store.setSetting("lastBrief", JSON.stringify(brief));
      const approval = runtime.store.getApproval("appr_aegis");
      expect(approval).toBeTruthy();
      runtime.store.updateApproval("appr_aegis", { status: "edited" });

      const today = todayView(runtime.store);
      expect(
        today.brief.needsYou.some(
          (item: { relatedId?: string }) => item.relatedId === "appr_aegis",
        ),
      ).toBe(true);
    } finally {
      cleanup();
    }
  });
});
