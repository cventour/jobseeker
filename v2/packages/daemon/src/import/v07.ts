import fs from "node:fs";
import path from "node:path";
import type { JobStore } from "../db/store.js";
import { parseFrontmatter, parseMarkdownTable } from "../markdown.js";
import { audit } from "../audit/log.js";

export interface ImportReport {
  companies: number;
  roles: number;
  applications: number;
  contacts: number;
  conversations: number;
  tasks: number;
  approvals: number;
}

function readIfExists(file: string): string | null {
  return fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null;
}

function listMd(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((name) => name.endsWith(".md"))
    .map((name) => path.join(dir, name));
}

function companyIdFor(store: JobStore, name: string): string {
  const existing = store.findCompanyByName(name);
  if (existing) return existing.id;
  return store.upsertCompany({ name }).id;
}

export function importV07(store: JobStore, dataDir: string): ImportReport {
  if (!fs.existsSync(dataDir)) {
    throw new Error(`v0.7 data directory not found: ${dataDir}`);
  }
  const report: ImportReport = {
    companies: 0,
    roles: 0,
    applications: 0,
    contacts: 0,
    conversations: 0,
    tasks: 0,
    approvals: 0,
  };

  const criteria = readIfExists(path.join(dataDir, "criteria.md"));
  if (criteria) {
    const { data } = parseFrontmatter(criteria);
    store.setProfile({ criteria_json: JSON.stringify(data) });
  }
  const profile = readIfExists(path.join(dataDir, "profile.md"));
  if (profile) {
    const { data, body } = parseFrontmatter(profile);
    store.setProfile({
      display_name: data.name ?? data.display_name ?? undefined,
      cv_text: body,
    });
  }

  const marketsDir = path.join(dataDir, "markets");
  if (fs.existsSync(marketsDir)) {
    for (const file of listMd(marketsDir)) {
      const market = path.basename(file, ".md");
      for (const row of parseMarkdownTable(fs.readFileSync(file, "utf8"))) {
        if (!row.company) continue;
        store.upsertCompany({
          name: row.company,
          hq: row.hq || null,
          careers_url: row.careers_url || null,
          linkedin_url: row.linkedin_url || null,
          market,
          tier: row.tier ? Number(row.tier) : null,
          notes: row.why || row.notes || null,
        });
        report.companies += 1;
      }
    }
  }

  for (const file of listMd(path.join(dataDir, "proposals"))) {
    const { data, body } = parseFrontmatter(fs.readFileSync(file, "utf8"));
    if (!data.company || !data.role) continue;
    const companyId = companyIdFor(store, data.company);
    store.upsertRole({
      id: data.id || path.basename(file, ".md"),
      company_id: companyId,
      company_name: data.company,
      title: data.role,
      location: data.location || null,
      market: data.market || null,
      source: data.source || null,
      job_url: data.job_url || null,
      req_id: data.req_id || null,
      status: data.status || "proposed",
      cv_match: data.cv_match ? Number(data.cv_match) : null,
      role_fit: data.role_fit ? Number(data.role_fit) : null,
      priority: data.priority ? Number(data.priority) : null,
      found_date: data.found_date || null,
      rationale: body,
    });
    report.roles += 1;
  }

  for (const file of listMd(path.join(dataDir, "applications"))) {
    const { data, body } = parseFrontmatter(fs.readFileSync(file, "utf8"));
    if (!data.company || !data.role) continue;
    companyIdFor(store, data.company);
    store.upsertApplication({
      id: data.id || path.basename(file, ".md"),
      company_name: data.company,
      role_title: data.role,
      kind: data.kind || "application",
      channel: data.channel || null,
      referrer: data.referrer || null,
      location: data.location || null,
      status: data.status || null,
      source: data.source || null,
      applied_date: data.applied_date || null,
      last_update: data.last_update || null,
      next_action: data.next_action || null,
      next_action_date: data.next_action_date || null,
      contact: data.contact || null,
      job_url: data.job_url || null,
      notes: body,
    });
    report.applications += 1;
  }

  const contacts = readIfExists(path.join(dataDir, "contacts.md"));
  if (contacts) {
    for (const row of parseMarkdownTable(contacts)) {
      if (!row.id) continue;
      store.upsertContact({
        id: row.id,
        name: row.name || null,
        company: row.company || null,
        role: row.role || null,
        email: row.email || null,
        linkedin_url: row.linkedin_url || null,
        notes: row.notes || null,
      });
      report.contacts += 1;
    }
  }

  const communications = readIfExists(path.join(dataDir, "communications.md"));
  if (communications) {
    for (const row of parseMarkdownTable(communications)) {
      if (!row.id) continue;
      const conv = store.upsertConversation({
        id: `conv_${row.id}`,
        channel: row.source || "unknown",
        subject: row.subject || null,
        related_application_id: row.related_application_id || null,
        thread_key: row.thread_url || row.id,
        last_message_at: row.date || null,
      });
      store.upsertMessage({
        id: row.id,
        conversation_id: conv.id,
        sent_at: row.date || null,
        from_addr: row.from || null,
        summary: row.summary || null,
        body: row.summary || null,
      });
      report.conversations += 1;
    }
  }

  const tasks = readIfExists(path.join(dataDir, "tasks.md"));
  if (tasks) {
    for (const row of parseMarkdownTable(tasks)) {
      if (!row.id) continue;
      store.upsertTask({
        id: row.id,
        due_date: row.due_date || null,
        type: row.type || null,
        who: row.who || null,
        related_id: row.related_id || null,
        status: row.status || "open",
        detail: row.detail || null,
      });
      report.tasks += 1;
    }
  }

  for (const file of listMd(path.join(dataDir, "approvals"))) {
    const { data, body } = parseFrontmatter(fs.readFileSync(file, "utf8"));
    const id = data.id || path.basename(file, ".md");
    if (store.getApproval(id)) continue;
    store.insertApproval({
      id,
      kind: data.kind === "apply" ? "apply" : "message",
      status: data.status || "pending",
      created_at: data.created || new Date().toISOString(),
      related_id: data.related_id || null,
      channel: data.channels || null,
      recipient: null,
      subject: data.summary || null,
      body,
      attachment: null,
      summary: data.summary || id,
      payload_json: JSON.stringify(data),
      decided_at: null,
    });
    report.approvals += 1;
  }

  const activity = readIfExists(path.join(dataDir, "activity.md"));
  if (activity) {
    for (const row of parseMarkdownTable(activity)) {
      store.appendAudit({
        at: row.timestamp || new Date().toISOString(),
        type: row.type || "imported",
        detail: row.detail || "",
        provider: null,
        model: null,
        data_categories: null,
        meta_json: JSON.stringify({ source: "v0.7" }),
      });
    }
  }

  audit(store, "import", `Imported v0.7 data from ${dataDir}`, { meta: report });
  return report;
}
