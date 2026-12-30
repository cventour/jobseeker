import fs from "node:fs";
import path from "node:path";
import type { JobStore } from "../db/store.js";
import { stringifyFrontmatter, stringifyMarkdownTable } from "../markdown.js";

function write(file: string, contents: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, contents, "utf8");
}

export function writeMarkdownMirror(store: JobStore, mirrorDir: string): void {
  fs.mkdirSync(mirrorDir, { recursive: true });
  write(
    path.join(mirrorDir, "README.md"),
    "# JobSeeker Markdown mirror\n\nThis folder is generated from the local SQLite store. Edit records in the app; the mirror is rewritten after each change.\n",
  );

  for (const company of store.listCompanies()) {
    write(
      path.join(mirrorDir, "companies", `${company.id}.md`),
      stringifyFrontmatter(
        {
          id: company.id,
          name: company.name,
          hq: company.hq,
          market: company.market,
          tier: company.tier,
          careers_url: company.careers_url,
        },
        company.notes ?? "",
      ),
    );
  }

  for (const role of store.listRoles()) {
    write(
      path.join(mirrorDir, "roles", `${role.id}.md`),
      stringifyFrontmatter(
        {
          id: role.id,
          company: role.company_name,
          title: role.title,
          location: role.location,
          status: role.status,
          cv_match: role.cv_match,
          job_url: role.job_url,
          source: role.source,
        },
        role.rationale ?? role.description ?? "",
      ),
    );
  }

  write(
    path.join(mirrorDir, "contacts.md"),
    `# Contacts\n\n${stringifyMarkdownTable(
      ["id", "name", "company", "role", "email", "linkedin_url", "notes"],
      store.listContacts().map((c) => ({
        id: c.id,
        name: c.name ?? "",
        company: c.company ?? "",
        role: c.role ?? "",
        email: c.email ?? "",
        linkedin_url: c.linkedin_url ?? "",
        notes: c.notes ?? "",
      })),
    )}`,
  );

  write(
    path.join(mirrorDir, "tasks.md"),
    `# Tasks\n\n${stringifyMarkdownTable(
      ["id", "due_date", "type", "who", "related_id", "status", "detail"],
      store.listTasks().map((t) => ({
        id: t.id,
        due_date: t.due_date ?? "",
        type: t.type ?? "",
        who: t.who ?? "",
        related_id: t.related_id ?? "",
        status: t.status,
        detail: t.detail ?? "",
      })),
    )}`,
  );

  for (const approval of store.listApprovals()) {
    write(
      path.join(mirrorDir, "approvals", `${approval.id}.md`),
      stringifyFrontmatter(
        {
          id: approval.id,
          kind: approval.kind,
          status: approval.status,
          channel: approval.channel,
          recipient: approval.recipient,
          subject: approval.subject,
          summary: approval.summary,
        },
        approval.body ?? "",
      ),
    );
  }

  for (const application of store.listApplications()) {
    write(
      path.join(mirrorDir, "applications", `${application.id}.md`),
      stringifyFrontmatter(
        {
          id: application.id,
          company: application.company_name,
          role: application.role_title,
          kind: application.kind,
          status: application.status,
          next_action: application.next_action,
        },
        application.notes ?? "",
      ),
    );
  }

  write(
    path.join(mirrorDir, "activity.md"),
    `# Activity\n\n${stringifyMarkdownTable(
      ["timestamp", "type", "detail", "provider", "model"],
      store.listAudit(200).map((row) => ({
        timestamp: row.at,
        type: row.type,
        detail: row.detail ?? "",
        provider: row.provider ?? "",
        model: row.model ?? "",
      })),
    )}`,
  );
}
