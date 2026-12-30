import { describe, expect, it } from "vitest";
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

describe("Today actions", () => {
  it("snoozes the follow-up linked through the approval and drops it from the brief", async () => {
    const { runtime, cleanup } = tempRuntime();
    const server = createApiServer(runtime);
    const port = await listen(server);
    try {
      seedSample(runtime.store);
      const response = await fetch(`http://127.0.0.1:${port}/v1/tasks/appr_aegis/snooze`, {
        method: "POST",
        headers: { authorization: `Bearer ${runtime.token}` },
      });
      expect(response.status).toBe(200);
      expect(runtime.store.getTask("task_followup_aegis")?.status).toBe("snoozed");
      expect(runtime.store.getTask("task_followup_aegis")?.snoozed_until).toMatch(
        /^\d{4}-\d{2}-\d{2}$/,
      );
      const unsnooze = await fetch(
        `http://127.0.0.1:${port}/v1/tasks/task_followup_aegis/unsnooze`,
        {
          method: "POST",
          headers: { authorization: `Bearer ${runtime.token}` },
        },
      );
      expect(unsnooze.status).toBe(200);
      expect(runtime.store.getTask("task_followup_aegis")?.status).toBe("open");
      const restored = todayView(runtime.store);
      expect(
        restored.brief.needsYou.some((item: { id: string }) => item.id === "need_followup"),
      ).toBe(true);
      const snoozeAgain = await fetch(`http://127.0.0.1:${port}/v1/tasks/appr_aegis/snooze`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${runtime.token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ until: "2099-01-01" }),
      });
      expect(snoozeAgain.status).toBe(200);
      expect(runtime.store.getTask("task_followup_aegis")?.snoozed_until).toBe("2099-01-01");
      const today = todayView(runtime.store);
      expect(today.brief.needsYou.some((item: { id: string }) => item.id === "need_followup")).toBe(
        false,
      );
      runtime.store.upsertTask({
        ...runtime.store.getTask("task_followup_aegis")!,
        status: "snoozed",
        snoozed_until: "2020-01-01",
      });
      const expired = todayView(runtime.store);
      expect(runtime.store.getTask("task_followup_aegis")?.status).toBe("open");
      expect(
        expired.brief.needsYou.some((item: { id: string }) => item.id === "need_followup"),
      ).toBe(true);
      expect(
        today.brief.comingUp.some(
          (item: { title: string }) => item.title === "Follow up with Aegis Networks",
        ),
      ).toBe(false);
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve())),
      );
      cleanup();
    }
  });

  it("passes a role and removes it from Needs You Today", async () => {
    const { runtime, cleanup } = tempRuntime();
    const server = createApiServer(runtime);
    const port = await listen(server);
    try {
      seedSample(runtime.store);
      const response = await fetch(`http://127.0.0.1:${port}/v1/roles/role_northwind_psa/pass`, {
        method: "POST",
        headers: { authorization: `Bearer ${runtime.token}` },
      });
      expect(response.status).toBe(200);
      expect(runtime.store.getRole("role_northwind_psa")?.status).toBe("dismissed");
      const today = todayView(runtime.store);
      expect(today.brief.needsYou.some((item: { id: string }) => item.id === "need_role")).toBe(
        false,
      );
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve())),
      );
      cleanup();
    }
  });
});
