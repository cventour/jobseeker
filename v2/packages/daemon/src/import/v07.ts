import fs from "node:fs";
import path from "node:path";
import { isHttpUrl, normalizeId } from "@jobseeker/core";
import type { JobStore } from "../db/store.js";
import { parseFrontmatter, parseMarkdownTable } from "../markdown.js";
import { audit } from "../audit/log.js";

function safeImportId(raw: string | undefined, fallback: string, prefix: string): string {
  return normalizeId(raw || fallback, prefix);
}

function safeUrl(value: string | undefined): string | null {
  if (!value) return null;
  return isHttpUrl(value) ? value : null;
}

export interface ImportReport {
  companies: number;
  roles: number;
  applications: number;
  contacts: number;
  conversations: number;
  tasks: number;
  approvals: number;
  boards: number;
  watermarks: number;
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
    boards: 0,
    watermarks: 0,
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
          careers_url: safeUrl(row.careers_url),
          linkedin_url: safeUrl(row.linkedin_url),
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
      id: safeImportId(data.id, path.basename(file, ".md"), "role"),
      company_id: companyId,
      company_name: data.company,
      title: data.role,
      location: data.location || null,
      market: data.market || null,
      source: data.source || null,
      job_url: safeUrl(data.job_url),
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
      id: safeImportId(data.id, path.basename(file, ".md"), "app"),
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
      job_url: safeUrl(data.job_url),
      notes: body,
    });
    report.applications += 1;
  }

  const contacts = readIfExists(path.join(dataDir, "contacts.md"));
  if (contacts) {
    for (const row of parseMarkdownTable(contacts)) {
      if (!row.id) continue;
      store.upsertContact({
        id: safeImportId(row.id, row.id, "contact"),
        name: row.name || null,
        company: row.company || null,
        role: row.role || null,
        email: row.email || null,
        linkedin_url: safeUrl(row.linkedin_url),
        notes: row.notes || null,
      });
      report.contacts += 1;
    }
  }

  const communications = readIfExists(path.join(dataDir, "communications.md"));
  if (communications) {
    for (const row of parseMarkdownTable(communications)) {
      if (!row.id) continue;
      const messageId = safeImportId(row.id, row.id, "msg");
      const conv = store.upsertConversation({
        id: safeImportId(`conv_${row.id}`, `conv_${row.id}`, "conv"),
        channel: row.source || "unknown",
        subject: row.subject || null,
        related_application_id: row.related_application_id
          ? safeImportId(row.related_application_id, row.related_application_id, "app")
          : null,
        thread_key: row.thread_url || row.id,
        last_message_at: row.date || null,
      });
      store.upsertMessage({
        id: messageId,
        conversation_id: conv.id,
        sent_at: row.date || null,
        from_addr: row.from || null,
        summary: row.summary || null,
        body: row.body || row.summary || null,
      });
      report.conversations += 1;
    }
  }

  const tasks = readIfExists(path.join(dataDir, "tasks.md"));
  if (tasks) {
    for (const row of parseMarkdownTable(tasks)) {
      if (!row.id) continue;
      store.upsertTask({
        id: safeImportId(row.id, row.id, "task"),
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
    const id = safeImportId(data.id, path.basename(file, ".md"), "appr");
    if (store.getApproval(id)) continue;
    const kind = data.kind === "apply" ? "apply" : data.kind === "send" ? "send" : "message";
    store.insertApproval({
      id,
      kind,
      status: "pending",
      created_at: data.created || new Date().toISOString(),
      related_id: data.related_id ? safeImportId(data.related_id, data.related_id, "rel") : null,
      channel: data.channels || null,
      recipient: null,
      subject: data.summary || null,
      body,
      attachment: null,
      summary: data.summary || id,
      payload_json: JSON.stringify({
        ...data,
        importedStatus: data.status || "pending",
        importedFrom: "v0.7",
      }),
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

  const boards = readIfExists(path.join(dataDir, "boards.md"));
  if (boards) {
    for (const row of parseMarkdownTable(boards)) {
      if (!row.company) continue;
      const existing = store.findCompanyByName(row.company);
      store.upsertCompany({
        id: existing?.id,
        name: row.company,
        careers_url: safeUrl(row.endpoint),
        market: row.market || existing?.market || null,
        notes:
          [row.ats, row.access, row.notes].filter(Boolean).join(" · ") || existing?.notes || null,
      });
      report.boards += 1;
    }
  }

  const watermarks = readIfExists(path.join(dataDir, "watermarks.md"));
  if (watermarks) {
    const rows = parseMarkdownTable(watermarks);
    store.setSetting("watermarks", JSON.stringify(rows));
    report.watermarks = rows.length;
  }

  audit(store, "import", `Imported v0.7 data from ${dataDir}`, { meta: report });
  return report;
}
