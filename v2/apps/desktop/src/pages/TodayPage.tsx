import { useEffect, useState } from "react";
import { api } from "../lib/api";

interface BriefItem {
  id: string;
  title: string;
  detail: string;
  kind: string;
  priority: string;
  actionLabel: string;
  relatedId?: string;
}

interface TodayData {
  brief: {
    headline: string;
    summary: string;
    needsYou: BriefItem[];
    comingUp: { when: string; title: string }[];
  } | null;
  run: { finished_at: string | null } | null;
  receipt: {
    channels: { id: string; label: string; detail: string }[];
    sent: number;
    note?: string;
  } | null;
  otherRoles: {
    id: string;
    title: string;
    company_name: string;
    cv_match: number | null;
    location: string | null;
    work_mode: string | null;
  }[];
  settings: { timezone: string };
}

export function TodayPage({
  onOpenRole,
  onOpenApproval,
}: {
  onOpenRole: (id: string) => void;
  onOpenApproval: (id: string) => void;
}) {
  const [data, setData] = useState<TodayData | null>(null);
  const [busy, setBusy] = useState(false);

  const load = async () => setData(await api<TodayData>("/v1/today"));
  useEffect(() => {
    void load();
  }, []);

  const runNow = async () => {
    setBusy(true);
    try {
      await api("/v1/run", { method: "POST" });
      await load();
    } finally {
      setBusy(false);
    }
  };

  if (!data?.brief) return <p className="muted pad">No brief yet.</p>;

  const finished = data.run?.finished_at
    ? new Date(data.run.finished_at).toLocaleTimeString("en-GB", {
        hour: "2-digit",
        minute: "2-digit",
        timeZone: data.settings.timezone,
      })
    : "07:12";

  return (
    <div className="today">
      <header className="page-head">
        <div>
          <h1>Today — Morning Brief</h1>
          <p>{data.brief.summary}</p>
        </div>
        <div className="head-actions">
          <span className="pill ok">Read-only run</span>
          <button className="btn ghost" onClick={() => void runNow()} disabled={busy}>
            {busy ? "Running…" : "Run now"}
          </button>
        </div>
      </header>

      <div className="channel-bar">
        {["Gmail", "Calendar", "WhatsApp", "LinkedIn"].map((label) => (
          <span key={label} className="channel">
            <i /> {label}
          </span>
        ))}
        <span className="muted run-time">Last run completed at {finished} Dubai time</span>
      </div>

      <div className="today-grid">
        <section>
          <h2>
            Needs You Today <span>{data.brief.needsYou.length} items</span>
          </h2>
          {data.brief.needsYou.map((item) => (
            <article key={item.id} className="card need">
              <div>
                <h3>{item.title}</h3>
                <p>{item.detail}</p>
                <div className="tags">
                  {item.kind === "followup" ? <span className="tag blue">Email draft ready</span> : null}
                  {item.priority === "high" ? <span className="tag amber">High priority</span> : null}
                  {item.kind === "role" ? <span className="tag blue">91% match</span> : null}
                  {item.kind === "role" ? <span className="tag green">Security</span> : null}
                  {item.kind === "interview" ? <span className="tag blue">Calendar</span> : null}
                  {item.kind === "interview" ? <span className="tag slate">Interview</span> : null}
                </div>
              </div>
              <div className="need-actions">
                {item.kind === "followup" ? <button className="btn ghost">Snooze</button> : null}
                {item.kind === "role" ? <button className="btn ghost">Pass</button> : null}
                <button
                  className="btn primary"
                  onClick={() => {
                    if (item.kind === "role" && item.relatedId) onOpenRole(item.relatedId);
                    else if (item.relatedId) onOpenApproval(item.relatedId);
                  }}
                >
                  {item.actionLabel}
                </button>
              </div>
            </article>
          ))}

          <h2 className="later">Other new roles</h2>
          {data.otherRoles.map((role) => (
            <button key={role.id} className="card role-row" onClick={() => onOpenRole(role.id)}>
              <strong>
                {role.title} — {role.company_name}
              </strong>
              <span>
                {Math.round((role.cv_match ?? 0) * 100)}% match · {role.location} · {role.work_mode}
              </span>
            </button>
          ))}
        </section>

        <aside className="rail">
          <section className="card">
            <h3>Last Run Receipt</h3>
            <p className="receipt-lead">4 channels synced, {data.receipt?.sent ?? 0} sent</p>
            <ul className="receipt">
              {(data.receipt?.channels ?? []).map((channel) => (
                <li key={channel.id}>
                  <span>{channel.label}</span>
                  <em>{channel.detail}</em>
                </li>
              ))}
            </ul>
            <p className="muted small">
              {data.receipt?.note ??
                "Unread chats were not opened. Private conversations were not saved."}
            </p>
          </section>
          <section className="card">
            <h3>Coming Up</h3>
            <ul className="coming">
              {data.brief.comingUp.map((item) => (
                <li key={item.title}>
                  <span>{item.when}</span>
                  <strong>{item.title}</strong>
                </li>
              ))}
            </ul>
          </section>
          <section className="card control">
            <strong>You stay in control</strong>
            <p>JobSeeker never applies or sends a message without your approval.</p>
          </section>
        </aside>
      </div>
    </div>
  );
}
