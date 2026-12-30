export const SCHEMA_SQL = `
PRAGMA foreign_keys = ON;
PRAGMA journal_mode = WAL;

CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS companies (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  hq TEXT,
  careers_url TEXT,
  linkedin_url TEXT,
  market TEXT,
  tier INTEGER,
  notes TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS roles (
  id TEXT PRIMARY KEY,
  company_id TEXT,
  company_name TEXT NOT NULL,
  title TEXT NOT NULL,
  location TEXT,
  work_mode TEXT,
  market TEXT,
  source TEXT,
  job_url TEXT,
  req_id TEXT,
  status TEXT NOT NULL,
  cv_match REAL,
  role_fit REAL,
  priority REAL,
  found_date TEXT,
  rationale TEXT,
  description TEXT,
  fit_json TEXT,
  duplicate_of TEXT,
  live INTEGER NOT NULL DEFAULT 1,
  saved INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS contacts (
  id TEXT PRIMARY KEY,
  name TEXT,
  company TEXT,
  role TEXT,
  email TEXT,
  linkedin_url TEXT,
  notes TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS conversations (
  id TEXT PRIMARY KEY,
  channel TEXT NOT NULL,
  subject TEXT,
  contact_id TEXT,
  related_application_id TEXT,
  thread_key TEXT,
  last_message_at TEXT,
  unread INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL,
  sent_at TEXT,
  direction TEXT,
  from_addr TEXT,
  body TEXT,
  summary TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS applications (
  id TEXT PRIMARY KEY,
  company_name TEXT NOT NULL,
  role_title TEXT NOT NULL,
  kind TEXT NOT NULL,
  channel TEXT,
  referrer TEXT,
  location TEXT,
  status TEXT,
  source TEXT,
  applied_date TEXT,
  last_update TEXT,
  next_action TEXT,
  next_action_date TEXT,
  contact TEXT,
  job_url TEXT,
  notes TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS tasks (
  id TEXT PRIMARY KEY,
  due_date TEXT,
  type TEXT,
  who TEXT,
  related_id TEXT,
  status TEXT NOT NULL,
  detail TEXT,
  snoozed_until TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS approvals (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  status TEXT NOT NULL,
  created_at TEXT NOT NULL,
  related_id TEXT,
  channel TEXT,
  recipient TEXT,
  subject TEXT,
  body TEXT,
  attachment TEXT,
  summary TEXT,
  payload_json TEXT,
  decided_at TEXT
);

CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,
  type TEXT NOT NULL,
  detail TEXT,
  provider TEXT,
  model TEXT,
  data_categories TEXT,
  meta_json TEXT
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS profile (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  display_name TEXT,
  cv_text TEXT,
  cv_filename TEXT,
  criteria_json TEXT
);

CREATE TABLE IF NOT EXISTS cv_variants (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  role_type TEXT,
  filename TEXT,
  text TEXT NOT NULL,
  is_fallback INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS contact_merges (
  id TEXT PRIMARY KEY,
  kept_id TEXT NOT NULL,
  absorbed_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  undone INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS runs (
  id TEXT PRIMARY KEY,
  started_at TEXT NOT NULL,
  finished_at TEXT,
  status TEXT NOT NULL,
  receipt_json TEXT
);

CREATE VIRTUAL TABLE IF NOT EXISTS search_fts USING fts5(
  entity_type,
  entity_id UNINDEXED,
  title,
  body
);
`;
