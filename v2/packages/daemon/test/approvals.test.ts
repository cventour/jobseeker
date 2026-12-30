import { describe, expect, it } from "vitest";
import { tempRuntime } from "./helpers.js";

describe("approval gate", () => {
  it("queues outbound actions and refuses to send in Phase 1", () => {
    const { runtime, cleanup } = tempRuntime();
    try {
      const queued = runtime.gate.queue({
        kind: "message",
        channel: "gmail",
        recipient: "sarah.chen@aegis.example",
        subject: "Follow-up",
        body: "Hello",
        summary: "Follow-up to Sarah Chen",
      });
      expect(queued.status).toBe("pending");
      expect(() => runtime.gate.execute(queued.id)).toThrow(/disabled/);
      const approved = runtime.gate.approve(queued.id);
      expect(approved.status).toBe("approved");
      expect(() => runtime.gate.execute(queued.id)).toThrow(/disabled/);
    } finally {
      cleanup();
    }
  });

  it("requires a new approval after an edit", () => {
    const { runtime, cleanup } = tempRuntime();
    try {
      const queued = runtime.gate.queue({
        kind: "apply",
        channel: "careers",
        recipient: "Northwind Security",
        body: "Draft application",
        summary: "Apply to Northwind",
      });
      const edited = runtime.gate.edit(queued.id, "Edited application");
      expect(edited.status).toBe("edited");
      const approved = runtime.gate.approve(queued.id);
      expect(approved.status).toBe("approved");
    } finally {
      cleanup();
    }
  });
});
