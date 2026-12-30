export interface CompanyRow {
  id: string;
  name: string;
  hq: string | null;
  careers_url: string | null;
  linkedin_url: string | null;
  market: string | null;
  tier: number | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface RoleRow {
  id: string;
  company_id: string | null;
  company_name: string;
  title: string;
  location: string | null;
  work_mode: string | null;
  market: string | null;
  source: string | null;
  job_url: string | null;
  req_id: string | null;
  status: string;
  cv_match: number | null;
  role_fit: number | null;
  priority: number | null;
  found_date: string | null;
  rationale: string | null;
  description: string | null;
  fit_json: string | null;
  cv_id: string | null;
  cv_reason: string | null;
  duplicate_of: string | null;
  live: number;
  saved: number;
  created_at: string;
  updated_at: string;
}

export interface ContactRow {
  id: string;
  name: string | null;
  company: string | null;
  role: string | null;
  email: string | null;
  linkedin_url: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface ConversationRow {
  id: string;
  channel: string;
  subject: string | null;
  contact_id: string | null;
  related_application_id: string | null;
  thread_key: string | null;
  last_message_at: string | null;
  unread: number;
  created_at: string;
  updated_at: string;
}

export interface MessageRow {
  id: string;
  conversation_id: string;
  sent_at: string | null;
  direction: string | null;
  from_addr: string | null;
  body: string | null;
  summary: string | null;
  created_at: string;
}

export interface ApplicationRow {
  id: string;
  company_name: string;
  role_title: string;
  kind: string;
  channel: string | null;
  referrer: string | null;
  location: string | null;
  status: string | null;
  source: string | null;
  applied_date: string | null;
  last_update: string | null;
  next_action: string | null;
  next_action_date: string | null;
  contact: string | null;
  job_url: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface TaskRow {
  id: string;
  due_date: string | null;
  type: string | null;
  who: string | null;
  related_id: string | null;
  status: string;
  detail: string | null;
  snoozed_until: string | null;
  created_at: string;
  updated_at: string;
}

export interface ApprovalRow {
  id: string;
  kind: string;
  status: string;
  created_at: string;
  related_id: string | null;
  channel: string | null;
  recipient: string | null;
  subject: string | null;
  body: string | null;
  attachment: string | null;
  summary: string | null;
  payload_json: string | null;
  decided_at: string | null;
}

export interface AuditRow {
  id: number;
  at: string;
  type: string;
  detail: string | null;
  provider: string | null;
  model: string | null;
  data_categories: string | null;
  meta_json: string | null;
}

export interface ProfileRow {
  id: number;
  display_name: string | null;
  cv_text: string | null;
  cv_filename: string | null;
  criteria_json: string | null;
}

export interface RunRow {
  id: string;
  started_at: string;
  finished_at: string | null;
  status: string;
  receipt_json: string | null;
}
