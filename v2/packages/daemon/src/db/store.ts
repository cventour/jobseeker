import { assertSafeId, newId } from "@jobseeker/core";
import type {
  ApplicationRow,
  ApprovalRow,
  AuditRow,
  CompanyRow,
  ContactRow,
  ConversationRow,
  MessageRow,
  ProfileRow,
  RoleRow,
  RunRow,
  TaskRow,
} from "./types.js";
import { nowIso, type SqliteStore, type SqlValue } from "./sqlite.js";

export interface SearchHit {
  entity_type: string;
  entity_id: string;
  title: string;
  body: string;
}

export class JobStore {
  constructor(readonly sql: SqliteStore) {}

  close(): void {
    this.sql.close();
  }

  private index(entityType: string, entityId: string, title: string, body: string): void {
    this.sql.run("DELETE FROM search_fts WHERE entity_type = ? AND entity_id = ?", [
      entityType,
      entityId,
    ]);
    this.sql.run(
      "INSERT INTO search_fts(entity_type, entity_id, title, body) VALUES (?, ?, ?, ?)",
      [entityType, entityId, title, body],
    );
  }

  search(query: string, limit = 25): SearchHit[] {
    const q = query.trim();
    if (!q) return [];
    const escaped = q.replace(/"/g, '""');
    return this.sql.all<SearchHit>(
      `SELECT entity_type, entity_id, title, body
       FROM search_fts
       WHERE search_fts MATCH ?
       LIMIT ?`,
      [`"${escaped}"`, limit],
    );
  }

  upsertCompany(input: Partial<CompanyRow> & { id?: string; name: string }): CompanyRow {
    const now = nowIso();
    const id = input.id ? assertSafeId(input.id) : newId("co");
    const existing = this.getCompany(id);
    const row: CompanyRow = {
      id,
      name: input.name,
      hq: input.hq ?? existing?.hq ?? null,
      careers_url: input.careers_url ?? existing?.careers_url ?? null,
      linkedin_url: input.linkedin_url ?? existing?.linkedin_url ?? null,
      market: input.market ?? existing?.market ?? null,
      tier: input.tier ?? existing?.tier ?? null,
      notes: input.notes ?? existing?.notes ?? null,
      created_at: existing?.created_at ?? now,
      updated_at: now,
    };
    this.sql.run(
      `INSERT INTO companies(id, name, hq, careers_url, linkedin_url, market, tier, notes, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         name=excluded.name, hq=excluded.hq, careers_url=excluded.careers_url,
         linkedin_url=excluded.linkedin_url, market=excluded.market, tier=excluded.tier,
         notes=excluded.notes, updated_at=excluded.updated_at`,
      [
        row.id,
        row.name,
        row.hq,
        row.careers_url,
        row.linkedin_url,
        row.market,
        row.tier,
        row.notes,
        row.created_at,
        row.updated_at,
      ],
    );
    this.index(
      "company",
      row.id,
      row.name,
      [row.hq, row.market, row.notes].filter(Boolean).join(" "),
    );
    return row;
  }

  getCompany(id: string): CompanyRow | undefined {
    return this.sql.get<CompanyRow>("SELECT * FROM companies WHERE id = ?", [id]);
  }

  findCompanyByName(name: string): CompanyRow | undefined {
    return this.sql.get<CompanyRow>("SELECT * FROM companies WHERE lower(name) = lower(?)", [name]);
  }

  listCompanies(): CompanyRow[] {
    return this.sql.all<CompanyRow>("SELECT * FROM companies ORDER BY name");
  }

  upsertRole(
    input: Partial<RoleRow> & { id?: string; company_name: string; title: string },
  ): RoleRow {
    const now = nowIso();
    const id = input.id ? assertSafeId(input.id) : newId("role");
    const existing = this.getRole(id);
    const row: RoleRow = {
      id,
      company_id: input.company_id ?? existing?.company_id ?? null,
      company_name: input.company_name,
      title: input.title,
      location: input.location ?? existing?.location ?? null,
      work_mode: input.work_mode ?? existing?.work_mode ?? null,
      market: input.market ?? existing?.market ?? null,
      source: input.source ?? existing?.source ?? null,
      job_url: input.job_url ?? existing?.job_url ?? null,
      req_id: input.req_id ?? existing?.req_id ?? null,
      status: input.status ?? existing?.status ?? "proposed",
      cv_match: input.cv_match ?? existing?.cv_match ?? null,
      role_fit: input.role_fit ?? existing?.role_fit ?? null,
      priority: input.priority ?? existing?.priority ?? null,
      found_date: input.found_date ?? existing?.found_date ?? null,
      rationale: input.rationale ?? existing?.rationale ?? null,
      description: input.description ?? existing?.description ?? null,
      fit_json: input.fit_json ?? existing?.fit_json ?? null,
      cv_id: input.cv_id ?? existing?.cv_id ?? null,
      cv_reason: input.cv_reason ?? existing?.cv_reason ?? null,
      duplicate_of: input.duplicate_of ?? existing?.duplicate_of ?? null,
      live: input.live ?? existing?.live ?? 1,
      saved: input.saved ?? existing?.saved ?? 0,
      created_at: existing?.created_at ?? now,
      updated_at: now,
    };
    this.sql.run(
      `INSERT INTO roles(
         id, company_id, company_name, title, location, work_mode, market, source, job_url, req_id,
         status, cv_match, role_fit, priority, found_date, rationale, description, fit_json,
         cv_id, cv_reason, duplicate_of, live, saved, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         company_id=excluded.company_id, company_name=excluded.company_name, title=excluded.title,
         location=excluded.location, work_mode=excluded.work_mode, market=excluded.market,
         source=excluded.source, job_url=excluded.job_url, req_id=excluded.req_id, status=excluded.status,
         cv_match=excluded.cv_match, role_fit=excluded.role_fit, priority=excluded.priority,
         found_date=excluded.found_date, rationale=excluded.rationale, description=excluded.description,
         fit_json=excluded.fit_json, cv_id=excluded.cv_id, cv_reason=excluded.cv_reason,
         duplicate_of=excluded.duplicate_of, live=excluded.live,
         saved=excluded.saved, updated_at=excluded.updated_at`,
      [
        row.id,
        row.company_id,
        row.company_name,
        row.title,
        row.location,
        row.work_mode,
        row.market,
        row.source,
        row.job_url,
        row.req_id,
        row.status,
        row.cv_match,
        row.role_fit,
        row.priority,
        row.found_date,
        row.rationale,
        row.description,
        row.fit_json,
        row.cv_id,
        row.cv_reason,
        row.duplicate_of,
        row.live,
        row.saved,
        row.created_at,
        row.updated_at,
      ],
    );
    this.index(
      "role",
      row.id,
      `${row.title} ${row.company_name}`,
      [row.location, row.rationale, row.description].filter(Boolean).join(" "),
    );
    return row;
  }

  getRole(id: string): RoleRow | undefined {
    return this.sql.get<RoleRow>("SELECT * FROM roles WHERE id = ?", [id]);
  }

  listRoles(filter?: { saved?: boolean; remote?: boolean; q?: string }): RoleRow[] {
    let rows = this.sql.all<RoleRow>(
      "SELECT * FROM roles WHERE status != 'dismissed' ORDER BY COALESCE(cv_match, 0) DESC, title",
    );
    if (filter?.saved) rows = rows.filter((r) => r.saved === 1 || r.status === "saved");
    if (filter?.remote) {
      rows = rows.filter((r) =>
        `${r.work_mode ?? ""} ${r.location ?? ""}`.toLowerCase().includes("remote"),
      );
    }
    if (filter?.q) {
      const q = filter.q.toLowerCase();
      rows = rows.filter((r) =>
        `${r.title} ${r.company_name} ${r.location ?? ""}`.toLowerCase().includes(q),
      );
    }
    return rows;
  }

  upsertContact(input: Partial<ContactRow> & { id?: string }): ContactRow {
    const now = nowIso();
    const id = input.id ? assertSafeId(input.id) : newId("contact");
    const existing = this.sql.get<ContactRow>("SELECT * FROM contacts WHERE id = ?", [id]);
    const row: ContactRow = {
      id,
      name: input.name ?? existing?.name ?? null,
      company: input.company ?? existing?.company ?? null,
      role: input.role ?? existing?.role ?? null,
      email: input.email ?? existing?.email ?? null,
      linkedin_url: input.linkedin_url ?? existing?.linkedin_url ?? null,
      notes: input.notes ?? existing?.notes ?? null,
      created_at: existing?.created_at ?? now,
      updated_at: now,
    };
    this.sql.run(
      `INSERT INTO contacts(id, name, company, role, email, linkedin_url, notes, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         name=excluded.name, company=excluded.company, role=excluded.role, email=excluded.email,
         linkedin_url=excluded.linkedin_url, notes=excluded.notes, updated_at=excluded.updated_at`,
      [
        row.id,
        row.name,
        row.company,
        row.role,
        row.email,
        row.linkedin_url,
        row.notes,
        row.created_at,
        row.updated_at,
      ],
    );
    this.index(
      "contact",
      row.id,
      row.name ?? row.email ?? row.id,
      [row.company, row.notes].join(" "),
    );
    return row;
  }

  listContacts(): ContactRow[] {
    return this.sql.all<ContactRow>("SELECT * FROM contacts ORDER BY name");
  }

  getContact(id: string): ContactRow | undefined {
    return this.sql.get<ContactRow>("SELECT * FROM contacts WHERE id = ?", [id]);
  }

  deleteContact(id: string): void {
    this.sql.run("DELETE FROM contacts WHERE id = ?", [id]);
  }

  listCvVariants(): Array<{
    id: string;
    name: string;
    role_type: string | null;
    filename: string | null;
    text: string;
    is_fallback: number;
    updated_at: string;
  }> {
    return this.sql.all("SELECT * FROM cv_variants ORDER BY updated_at DESC");
  }

  upsertCvVariant(input: {
    id?: string;
    name: string;
    roleType?: string | null;
    filename?: string | null;
    text: string;
    fallback?: boolean;
  }) {
    const now = nowIso();
    const id = input.id ? assertSafeId(input.id) : newId("cv");
    if (input.fallback) this.sql.run("UPDATE cv_variants SET is_fallback = 0");
    this.sql.run(
      `INSERT INTO cv_variants(id, name, role_type, filename, text, is_fallback, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET name=excluded.name, role_type=excluded.role_type,
         filename=excluded.filename, text=excluded.text, is_fallback=excluded.is_fallback, updated_at=excluded.updated_at`,
      [
        id,
        input.name,
        input.roleType ?? null,
        input.filename ?? null,
        input.text,
        input.fallback ? 1 : 0,
        now,
        now,
      ],
    );
    return this.sql.get("SELECT * FROM cv_variants WHERE id = ?", [id]);
  }

  recordMerge(keptId: string, absorbed: ContactRow): string {
    const id = newId("merge");
    this.sql.run(
      "INSERT INTO contact_merges(id, kept_id, absorbed_json, created_at, undone) VALUES (?, ?, ?, ?, 0)",
      [id, keptId, JSON.stringify(absorbed), nowIso()],
    );
    return id;
  }

  getMerge(
    id: string,
  ): { id: string; kept_id: string; absorbed_json: string; undone: number } | undefined {
    return this.sql.get("SELECT * FROM contact_merges WHERE id = ?", [id]);
  }

  markMergeUndone(id: string): void {
    this.sql.run("UPDATE contact_merges SET undone = 1 WHERE id = ?", [id]);
  }

  listOpenMerges(): Array<{
    id: string;
    kept_id: string;
    absorbed_json: string;
    created_at: string;
  }> {
    return this.sql.all(
      "SELECT id, kept_id, absorbed_json, created_at FROM contact_merges WHERE undone = 0 ORDER BY created_at DESC",
    );
  }

  upsertConversation(
    input: Partial<ConversationRow> & { id?: string; channel: string },
  ): ConversationRow {
    const now = nowIso();
    const id = input.id ? assertSafeId(input.id) : newId("conv");
    const existing = this.sql.get<ConversationRow>("SELECT * FROM conversations WHERE id = ?", [
      id,
    ]);
    const row: ConversationRow = {
      id,
      channel: input.channel,
      subject: input.subject ?? existing?.subject ?? null,
      contact_id: input.contact_id ?? existing?.contact_id ?? null,
      related_application_id:
        input.related_application_id ?? existing?.related_application_id ?? null,
      thread_key: input.thread_key ?? existing?.thread_key ?? null,
      last_message_at: input.last_message_at ?? existing?.last_message_at ?? null,
      unread: input.unread ?? existing?.unread ?? 0,
      created_at: existing?.created_at ?? now,
      updated_at: now,
    };
    this.sql.run(
      `INSERT INTO conversations(
         id, channel, subject, contact_id, related_application_id, thread_key, last_message_at,
         unread, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         channel=excluded.channel, subject=excluded.subject, contact_id=excluded.contact_id,
         related_application_id=excluded.related_application_id, thread_key=excluded.thread_key,
         last_message_at=excluded.last_message_at, unread=excluded.unread, updated_at=excluded.updated_at`,
      [
        row.id,
        row.channel,
        row.subject,
        row.contact_id,
        row.related_application_id,
        row.thread_key,
        row.last_message_at,
        row.unread,
        row.created_at,
        row.updated_at,
      ],
    );
    this.index("conversation", row.id, row.subject ?? row.id, row.channel);
    return row;
  }

  upsertMessage(input: Partial<MessageRow> & { id?: string; conversation_id: string }): MessageRow {
    const now = nowIso();
    const id = input.id ? assertSafeId(input.id) : newId("msg");
    const row: MessageRow = {
      id,
      conversation_id: input.conversation_id,
      sent_at: input.sent_at ?? now,
      direction: input.direction ?? "inbound",
      from_addr: input.from_addr ?? null,
      body: input.body ?? null,
      summary: input.summary ?? null,
      created_at: now,
    };
    this.sql.run(
      `INSERT INTO messages(id, conversation_id, sent_at, direction, from_addr, body, summary, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         conversation_id=excluded.conversation_id, sent_at=excluded.sent_at, direction=excluded.direction,
         from_addr=excluded.from_addr, body=excluded.body, summary=excluded.summary`,
      [
        row.id,
        row.conversation_id,
        row.sent_at,
        row.direction,
        row.from_addr,
        row.body,
        row.summary,
        row.created_at,
      ],
    );
    this.index("message", row.id, row.summary ?? row.id, row.body ?? "");
    return row;
  }

  listConversations(): ConversationRow[] {
    return this.sql.all<ConversationRow>(
      "SELECT * FROM conversations ORDER BY last_message_at DESC",
    );
  }

  listMessages(conversationId: string): MessageRow[] {
    return this.sql.all<MessageRow>(
      "SELECT * FROM messages WHERE conversation_id = ? ORDER BY sent_at",
      [conversationId],
    );
  }

  upsertApplication(
    input: Partial<ApplicationRow> & { id?: string; company_name: string; role_title: string },
  ): ApplicationRow {
    const now = nowIso();
    const id = input.id ? assertSafeId(input.id) : newId("app");
    const existing = this.sql.get<ApplicationRow>("SELECT * FROM applications WHERE id = ?", [id]);
    const row: ApplicationRow = {
      id,
      company_name: input.company_name,
      role_title: input.role_title,
      kind: input.kind ?? existing?.kind ?? "application",
      channel: input.channel ?? existing?.channel ?? null,
      referrer: input.referrer ?? existing?.referrer ?? null,
      location: input.location ?? existing?.location ?? null,
      status: input.status ?? existing?.status ?? null,
      source: input.source ?? existing?.source ?? null,
      applied_date: input.applied_date ?? existing?.applied_date ?? null,
      last_update: input.last_update ?? existing?.last_update ?? null,
      next_action: input.next_action ?? existing?.next_action ?? null,
      next_action_date: input.next_action_date ?? existing?.next_action_date ?? null,
      contact: input.contact ?? existing?.contact ?? null,
      job_url: input.job_url ?? existing?.job_url ?? null,
      notes: input.notes ?? existing?.notes ?? null,
      created_at: existing?.created_at ?? now,
      updated_at: now,
    };
    this.sql.run(
      `INSERT INTO applications(
         id, company_name, role_title, kind, channel, referrer, location, status, source,
         applied_date, last_update, next_action, next_action_date, contact, job_url, notes,
         created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         company_name=excluded.company_name, role_title=excluded.role_title, kind=excluded.kind,
         channel=excluded.channel, referrer=excluded.referrer, location=excluded.location,
         status=excluded.status, source=excluded.source, applied_date=excluded.applied_date,
         last_update=excluded.last_update, next_action=excluded.next_action,
         next_action_date=excluded.next_action_date, contact=excluded.contact, job_url=excluded.job_url,
         notes=excluded.notes, updated_at=excluded.updated_at`,
      [
        row.id,
        row.company_name,
        row.role_title,
        row.kind,
        row.channel,
        row.referrer,
        row.location,
        row.status,
        row.source,
        row.applied_date,
        row.last_update,
        row.next_action,
        row.next_action_date,
        row.contact,
        row.job_url,
        row.notes,
        row.created_at,
        row.updated_at,
      ],
    );
    this.index(
      "application",
      row.id,
      `${row.role_title} ${row.company_name}`,
      [row.status, row.next_action, row.notes].filter(Boolean).join(" "),
    );
    return row;
  }

  listApplications(): ApplicationRow[] {
    return this.sql.all<ApplicationRow>("SELECT * FROM applications ORDER BY last_update DESC");
  }

  upsertTask(input: Partial<TaskRow> & { id?: string; status?: string }): TaskRow {
    const now = nowIso();
    const id = input.id ? assertSafeId(input.id) : newId("task");
    const existing = this.sql.get<TaskRow>("SELECT * FROM tasks WHERE id = ?", [id]);
    const row: TaskRow = {
      id,
      due_date: input.due_date ?? existing?.due_date ?? null,
      type: input.type ?? existing?.type ?? null,
      who: input.who ?? existing?.who ?? null,
      related_id: input.related_id ?? existing?.related_id ?? null,
      status: input.status ?? existing?.status ?? "open",
      detail: input.detail ?? existing?.detail ?? null,
      snoozed_until:
        input.snoozed_until !== undefined ? input.snoozed_until : (existing?.snoozed_until ?? null),
      created_at: existing?.created_at ?? now,
      updated_at: now,
    };
    this.sql.run(
      `INSERT INTO tasks(id, due_date, type, who, related_id, status, detail, snoozed_until, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         due_date=excluded.due_date, type=excluded.type, who=excluded.who, related_id=excluded.related_id,
         status=excluded.status, detail=excluded.detail, snoozed_until=excluded.snoozed_until,
         updated_at=excluded.updated_at`,
      [
        row.id,
        row.due_date,
        row.type,
        row.who,
        row.related_id,
        row.status,
        row.detail,
        row.snoozed_until,
        row.created_at,
        row.updated_at,
      ],
    );
    this.index("task", row.id, row.detail ?? row.id, [row.who, row.type].filter(Boolean).join(" "));
    return row;
  }

  listTasks(): TaskRow[] {
    return this.sql.all<TaskRow>("SELECT * FROM tasks ORDER BY due_date");
  }

  wakeDueSnoozes(today: string): void {
    for (const task of this.listTasks()) {
      if (task.status === "snoozed" && task.snoozed_until && task.snoozed_until <= today) {
        this.upsertTask({ ...task, status: "open", snoozed_until: null });
      }
    }
  }

  insertApproval(row: ApprovalRow): ApprovalRow {
    assertSafeId(row.id);
    this.sql.run(
      `INSERT INTO approvals(
         id, kind, status, created_at, related_id, channel, recipient, subject, body, attachment,
         summary, payload_json, decided_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        row.id,
        row.kind,
        row.status,
        row.created_at,
        row.related_id,
        row.channel,
        row.recipient,
        row.subject,
        row.body,
        row.attachment,
        row.summary,
        row.payload_json,
        row.decided_at,
      ],
    );
    this.index("approval", row.id, row.summary ?? row.id, row.body ?? "");
    return row;
  }

  getApproval(id: string): ApprovalRow | undefined {
    return this.sql.get<ApprovalRow>("SELECT * FROM approvals WHERE id = ?", [id]);
  }

  findPendingApproval(relatedId: string, kind: string): ApprovalRow | undefined {
    return this.sql.get<ApprovalRow>(
      `SELECT * FROM approvals
       WHERE related_id = ? AND kind = ? AND status IN ('pending', 'edited')
       ORDER BY created_at DESC LIMIT 1`,
      [relatedId, kind],
    );
  }

  getTask(id: string): TaskRow | undefined {
    return this.sql.get<TaskRow>("SELECT * FROM tasks WHERE id = ?", [id]);
  }

  listApprovals(): ApprovalRow[] {
    return this.sql.all<ApprovalRow>("SELECT * FROM approvals ORDER BY created_at DESC");
  }

  updateApproval(id: string, patch: Partial<ApprovalRow>): ApprovalRow {
    const existing = this.getApproval(id);
    if (!existing) throw new Error("Approval not found");
    const next = { ...existing, ...patch };
    this.sql.run(
      `UPDATE approvals SET status=?, body=?, subject=?, decided_at=?, summary=? WHERE id=?`,
      [next.status, next.body, next.subject, next.decided_at, next.summary, id],
    );
    return this.getApproval(id)!;
  }

  appendAudit(entry: Omit<AuditRow, "id">): void {
    this.sql.run(
      `INSERT INTO audit_log(at, type, detail, provider, model, data_categories, meta_json)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        entry.at,
        entry.type,
        entry.detail,
        entry.provider,
        entry.model,
        entry.data_categories,
        entry.meta_json,
      ],
    );
  }

  listAudit(limit = 100): AuditRow[] {
    return this.sql.all<AuditRow>("SELECT * FROM audit_log ORDER BY id DESC LIMIT ?", [limit]);
  }

  getSetting(key: string): string | undefined {
    return this.sql.get<{ value: string }>("SELECT value FROM settings WHERE key = ?", [key])
      ?.value;
  }

  setSetting(key: string, value: string): void {
    this.sql.run(
      `INSERT INTO settings(key, value) VALUES (?, ?)
       ON CONFLICT(key) DO UPDATE SET value=excluded.value`,
      [key, value],
    );
  }

  getProfile(): ProfileRow {
    const row = this.sql.get<ProfileRow>("SELECT * FROM profile WHERE id = 1");
    if (row) return row;
    this.sql.run(
      "INSERT INTO profile(id, display_name, cv_text, cv_filename, criteria_json) VALUES (1, ?, ?, ?, ?)",
      [null, "", null, "{}"],
    );
    return this.sql.get<ProfileRow>("SELECT * FROM profile WHERE id = 1")!;
  }

  setProfile(patch: Partial<ProfileRow>): ProfileRow {
    const current = this.getProfile();
    this.sql.run(
      `UPDATE profile SET display_name=?, cv_text=?, cv_filename=?, criteria_json=? WHERE id=1`,
      [
        patch.display_name ?? current.display_name,
        patch.cv_text ?? current.cv_text,
        patch.cv_filename ?? current.cv_filename,
        patch.criteria_json ?? current.criteria_json,
      ],
    );
    return this.getProfile();
  }

  insertRun(row: RunRow): void {
    this.sql.run(
      `INSERT INTO runs(id, started_at, finished_at, status, receipt_json) VALUES (?, ?, ?, ?, ?)`,
      [row.id, row.started_at, row.finished_at, row.status, row.receipt_json],
    );
  }

  updateRun(id: string, patch: Partial<RunRow>): void {
    const existing = this.sql.get<RunRow>("SELECT * FROM runs WHERE id = ?", [id]);
    if (!existing) return;
    this.sql.run(`UPDATE runs SET finished_at=?, status=?, receipt_json=? WHERE id=?`, [
      patch.finished_at ?? existing.finished_at,
      patch.status ?? existing.status,
      patch.receipt_json ?? existing.receipt_json,
      id,
    ]);
  }

  latestRun(): RunRow | undefined {
    return this.sql.get<RunRow>("SELECT * FROM runs ORDER BY started_at DESC LIMIT 1");
  }

  listRuns(limit = 10): RunRow[] {
    return this.sql.all<RunRow>("SELECT * FROM runs ORDER BY started_at DESC LIMIT ?", [limit]);
  }

  counts(): Record<string, number> {
    const tables = [
      "companies",
      "roles",
      "contacts",
      "conversations",
      "messages",
      "applications",
      "tasks",
      "approvals",
    ];
    const out: Record<string, number> = {};
    for (const table of tables) {
      out[table] = this.sql.get<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`)?.n ?? 0;
    }
    return out;
  }

  clearAll(): void {
    this.sql.transaction(() => {
      for (const table of [
        "search_fts",
        "messages",
        "conversations",
        "roles",
        "companies",
        "contacts",
        "applications",
        "tasks",
        "approvals",
        "audit_log",
        "runs",
      ]) {
        this.sql.exec(`DELETE FROM ${table}`);
      }
    });
  }
}

export function asSql(value: SqlValue): SqlValue {
  return value;
}
