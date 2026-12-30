import { useEffect, useState } from "react";
import { api } from "../lib/api";

interface Approval {
  id: string;
  kind: string;
  status: string;
  channel: string | null;
  recipient: string | null;
  subject: string | null;
  body: string | null;
  attachment: string | null;
  summary: string | null;
}

interface SettingsPayload {
  settings: {
    localOnly: boolean;
    redactPersonalDetails: boolean;
    keepUnreadChatsUnread: boolean;
    ignorePrivateConversations: boolean;
  };
}

export function ApprovalsPage({
  selectedId,
  onSelect,
}: {
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  const [pending, setPending] = useState<Approval[]>([]);
  const [recent, setRecent] = useState<Approval[]>([]);
  const [current, setCurrent] = useState<Approval | null>(null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [settings, setSettings] = useState<SettingsPayload["settings"] | null>(null);

  const load = async () => {
    const data = await api<{ pending: Approval[]; recent: Approval[] }>("/v1/approvals");
    setPending(data.pending);
    setRecent(data.recent);
    const selectedPending = data.pending.find((item) => item.id === selectedId);
    const next = selectedPending ?? data.pending[0] ?? null;
    if (next) {
      if (next.id !== selectedId) onSelect(next.id);
      setCurrent(next);
      setDraft(next.body ?? "");
      setEditing(false);
    } else {
      setCurrent(null);
      setDraft("");
    }
    const s = await api<SettingsPayload>("/v1/settings");
    setSettings(s.settings);
  };

  useEffect(() => {
    void load();
  }, [selectedId]);

  const toggle = async (key: keyof SettingsPayload["settings"], value: boolean) => {
    await api("/v1/settings", { method: "PUT", body: JSON.stringify({ [key]: value }) });
    await load();
  };

  return (
    <div className="approvals">
      <header className="page-head">
        <div>
          <h1>Approval Queue & Privacy Boundary</h1>
          <p>Review exactly what will leave your device, and manage what JobSeeker can read.</p>
        </div>
        <span className="pill blue">{pending.length} pending</span>
      </header>

      <div className="approvals-grid">
        <aside>
          <h2>Waiting for You</h2>
          {pending.map((item) => (
            <button
              key={item.id}
              className={item.id === current?.id ? "queue-item active" : "queue-item"}
              onClick={() => onSelect(item.id)}
            >
              <strong>{item.kind === "apply" ? "Job application" : "Follow-up email"}</strong>
              <span>{item.summary}</span>
            </button>
          ))}
          <section className="card recent">
            <h3>Recent Decisions</h3>
            {recent.map((item) => (
              <p key={item.id}>
                <strong>{item.summary}</strong>
                <span>{item.status === "approved" ? "Saved as a draft" : "Dismissed"}</span>
              </p>
            ))}
          </section>
        </aside>

        {current ? (
          <section className="card draft">
            <div className="draft-head">
              <div>
                <span className="muted small">Pending Approval</span>
                <h2>{current.summary}</h2>
              </div>
              <span className="pill blue">
                {current.kind === "apply" ? "Application draft" : "Gmail draft only"}
              </span>
            </div>
            <dl>
              <div>
                <dt>To</dt>
                <dd>{current.recipient}</dd>
              </div>
              <div>
                <dt>Subject</dt>
                <dd>{current.subject}</dd>
              </div>
              <div>
                <dt>Attachment</dt>
                <dd>{current.attachment ?? "None"}</dd>
              </div>
            </dl>
            {editing ? (
              <textarea value={draft} onChange={(e) => setDraft(e.target.value)} rows={8} />
            ) : (
              <pre className="draft-body">{current.body}</pre>
            )}
            <p className="muted small">
              Based on the saved contact. The recipient matches your saved contact.
            </p>
            <div className="draft-actions">
              <span>Editing this draft requires a new approval.</span>
              <div>
                <button
                  className="btn ghost"
                  onClick={() =>
                    void api(`/v1/approvals/${current.id}/dismiss`, { method: "POST" }).then(load)
                  }
                >
                  Dismiss
                </button>
                {editing ? (
                  <button
                    className="btn ghost"
                    onClick={() =>
                      void api(`/v1/approvals/${current.id}/edit`, {
                        method: "POST",
                        body: JSON.stringify({ body: draft }),
                      }).then(() => {
                        setEditing(false);
                        return load();
                      })
                    }
                  >
                    Save edit
                  </button>
                ) : (
                  <button className="btn ghost" onClick={() => setEditing(true)}>
                    Edit draft
                  </button>
                )}
                <button
                  className="btn primary"
                  onClick={() =>
                    void api(`/v1/approvals/${current.id}/approve`, { method: "POST" }).then(load)
                  }
                >
                  Approve & Save Draft
                </button>
              </div>
            </div>
          </section>
        ) : null}
      </div>

      <section className="card privacy">
        <div className="privacy-head">
          <div>
            <h2>Privacy & Trust Controls</h2>
            <p>
              Records stay on this device. Relevant content is sent to your chosen AI provider only
              to analyze it.
            </p>
          </div>
          <button className="btn ghost" onClick={() => void api("/v1/mirror")}>
            Export Markdown
          </button>
        </div>
        <div className="toggles">
          <Toggle
            title="Local storage"
            detail="Keep records in a local database. Store credentials in the system keychain."
            on
            locked
          />
          <Toggle
            title="Keep unread chats unread"
            detail="Never open an unread chat. Read only job-related chats you have already read."
            on={settings?.keepUnreadChatsUnread ?? true}
            onChange={(v) => void toggle("keepUnreadChatsUnread", v)}
          />
          <Toggle
            title="Redact personal details"
            detail="Remove unnecessary personal details before sending content to an AI model."
            on={settings?.redactPersonalDetails ?? true}
            onChange={(v) => void toggle("redactPersonalDetails", v)}
          />
          <Toggle
            title="Ignore private conversations"
            detail="Do not store personal chats or conversations on your ignored list."
            on={settings?.ignorePrivateConversations ?? true}
            onChange={(v) => void toggle("ignorePrivateConversations", v)}
          />
          <Toggle
            title="Optional local AI model"
            detail="Use a model on this device instead of a cloud AI provider."
            on={settings?.localOnly ?? false}
            onChange={(v) => void toggle("localOnly", v)}
          />
          <Toggle
            title="Approval required"
            detail="Sending and applying always require your approval of the exact content."
            on
            locked
            badge="Always on"
          />
        </div>
      </section>
    </div>
  );
}

function Toggle({
  title,
  detail,
  on,
  locked,
  badge,
  onChange,
}: {
  title: string;
  detail: string;
  on: boolean;
  locked?: boolean;
  badge?: string;
  onChange?: (value: boolean) => void;
}) {
  return (
    <label className="toggle">
      <span>
        <strong>{title}</strong>
        <em>{detail}</em>
      </span>
      {badge ? <b className="pill ok">{badge}</b> : null}
      <input
        type="checkbox"
        checked={on}
        disabled={locked}
        onChange={(e) => onChange?.(e.target.checked)}
      />
    </label>
  );
}
