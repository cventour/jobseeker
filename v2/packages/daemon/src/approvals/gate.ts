import { newId, OutboundRequestSchema, type OutboundRequest } from "@jobseeker/core";
import type { JobStore } from "../db/store.js";
import { nowIso } from "../db/sqlite.js";
import { audit } from "../audit/log.js";

const OUTBOUND_KINDS = new Set(["send", "apply", "message"]);

export class ApprovalGate {
  constructor(private readonly store: JobStore) {}

  queue(input: OutboundRequest) {
    const parsed = OutboundRequestSchema.parse(input);
    const row = this.store.insertApproval({
      id: newId("appr"),
      kind: parsed.kind,
      status: "pending",
      created_at: nowIso(),
      related_id: parsed.relatedId ?? null,
      channel: parsed.channel,
      recipient: parsed.recipient,
      subject: parsed.subject ?? null,
      body: parsed.body,
      attachment: parsed.attachment ?? null,
      summary: parsed.summary,
      payload_json: JSON.stringify(parsed),
      decided_at: null,
    });
    audit(this.store, "approval-queued", parsed.summary, { meta: { id: row.id, kind: row.kind } });
    return row;
  }

  approve(id: string) {
    const row = this.require(id);
    if (row.status !== "pending" && row.status !== "edited") {
      throw new Error("Only pending approvals can be released");
    }
    const next = this.store.updateApproval(id, { status: "approved", decided_at: nowIso() });
    audit(this.store, "approval-approved", next.summary ?? id, { meta: { id } });
    return next;
  }

  edit(id: string, body: string, subject?: string) {
    this.require(id);
    const next = this.store.updateApproval(id, {
      status: "edited",
      body,
      subject: subject ?? this.require(id).subject,
      decided_at: null,
    });
    audit(this.store, "approval-edited", next.summary ?? id, { meta: { id } });
    return next;
  }

  dismiss(id: string) {
    this.require(id);
    const next = this.store.updateApproval(id, { status: "dismissed", decided_at: nowIso() });
    audit(this.store, "approval-dismissed", next.summary ?? id, { meta: { id } });
    return next;
  }

  /**
   * Phase 1 never sends. Even an approved item is recorded and held.
   * Channel connectors will consume released items in a later phase.
   */
  execute(_id: string): never {
    throw new Error(
      "Outbound send/apply is disabled in Phase 1. Approvals can be saved, not sent.",
    );
  }

  assertNotOutbound(kind: string): void {
    if (OUTBOUND_KINDS.has(kind)) {
      throw new Error("Outbound actions must go through the approval gate");
    }
  }

  private require(id: string) {
    const row = this.store.getApproval(id);
    if (!row) throw new Error("Approval not found");
    return row;
  }
}
