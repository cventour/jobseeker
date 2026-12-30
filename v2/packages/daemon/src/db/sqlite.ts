import { DatabaseSync } from "node:sqlite";
import { SCHEMA_SQL } from "./schema.js";

export type SqlValue = string | number | bigint | null | Uint8Array;

export class SqliteStore {
  readonly db: DatabaseSync;

  constructor(file: string) {
    this.db = new DatabaseSync(file);
    this.db.exec(SCHEMA_SQL);
    const taskColumns = this.db.prepare("PRAGMA table_info(tasks)").all() as Array<{
      name: string;
    }>;
    if (!taskColumns.some((column) => column.name === "snoozed_until")) {
      this.db.exec("ALTER TABLE tasks ADD COLUMN snoozed_until TEXT");
    }
    const roleColumns = this.db.prepare("PRAGMA table_info(roles)").all() as Array<{
      name: string;
    }>;
    if (!roleColumns.some((column) => column.name === "cv_id")) {
      this.db.exec("ALTER TABLE roles ADD COLUMN cv_id TEXT");
    }
    if (!roleColumns.some((column) => column.name === "cv_reason")) {
      this.db.exec("ALTER TABLE roles ADD COLUMN cv_reason TEXT");
    }
  }

  exec(sql: string): void {
    this.db.exec(sql);
  }

  run(sql: string, params: SqlValue[] = []): void {
    this.db.prepare(sql).run(...params);
  }

  get<T>(sql: string, params: SqlValue[] = []): T | undefined {
    return this.db.prepare(sql).get(...params) as T | undefined;
  }

  all<T>(sql: string, params: SqlValue[] = []): T[] {
    return this.db.prepare(sql).all(...params) as T[];
  }

  transaction<T>(fn: () => T): T {
    this.db.exec("BEGIN");
    try {
      const result = fn();
      this.db.exec("COMMIT");
      return result;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  close(): void {
    this.db.close();
  }
}

export function nowIso(): string {
  return new Date().toISOString();
}
