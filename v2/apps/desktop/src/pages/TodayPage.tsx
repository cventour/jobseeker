import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { ensureRedactionAck } from "../lib/redaction";

interface BriefItem {
  id: string;
  title: string;
  detail: string;
  kind: string;
  priority: string;
  actionLabel: string;
  relatedId?: string;
}

interface Role {
  id: string;
  title: string;
  company_name: string;
  cv_match: number | null;
  location: string | null;
  work_mode: string | null;
  market: string | null;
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
  roles: Role[];
  otherRoles: Role[];
  snoozed: {
    id: string;
    who: string | null;
    detail: string | null;
    snoozed_until: string | null;
  }[];
  settings: { timezone: string; taskModels: { morningBrief: { provider: string; model: string } } };
  dailyRun: {
    steps: Array<{
      id: string;
      status: string;
      durationMs: number;
      error: string | null;
    }>;
  } | null;
}

export function TodayPage({
  onOpenRole,
  onOpenApproval,
  onOpenPipeline,
  onNotice,
}: {
  onOpenRole: (id: string) => void;
  onOpenApproval: (id: string) => void;
  onOpenPipeline: () => void;
  onNotice: (message: string) => void;
}) {
  const [data, setData] = useState<TodayData | null>(null);
  const [busy, setBusy] = useState(false);
  const [snoozeDate, setSnoozeDate] = useState("");
  const [channels, setChannels] = useState<
    Array<{ id: string; label: string; connected: boolean }>
  >([]);

  const load = async () => {
    setData(await api<TodayData>("/v1/today"));
    const connectors =
      await api<Array<{ id: string; label: string; connected: boolean }>>("/v1/connectors");
    setChannels(
      connectors.filter(
        (item) =>
          item.id === "gmail" ||
          item.id === "calendar" ||
          item.id === "linkedin" ||
          item.id === "whatsapp",
      ),
    );
  };
  useEffect(() => {
    void load();
  }, []);

  useEffect(() => {
    const closeMenus = (event: Event) => {
      const target = event.target;
      document.querySelectorAll("details.snooze-menu[open]").forEach((menu) => {
        if (event.type === "keydown" || !(target instanceof Node) || !menu.contains(target)) {
          menu.removeAttribute("open");
        }
      });
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeMenus(event);
    };
    document.addEventListener("mousedown", closeMenus);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", closeMenus);
      document.removeEventListener("keydown", onKey);
    };
  }, []);

  const runNow = async () => {
    setBusy(true);
    try {
      await ensureRedactionAck({ task: "morningBrief" });
      await api("/v1/run", { method: "POST" });
      await load();
    } finally {
      setBusy(false);
    }
  };

  if (!data) return <p className="muted pad">Loading today…</p>;
  if (!data.brief) {
    return (
      <div>
        <header className="page-head">
          <div>
            <h1>Today — Morning Brief</h1>
            <p>No brief yet. Run a read-only morning brief when you are ready.</p>
          </div>
          <button className="btn primary" onClick={() => void runNow()} disabled={busy}>
            {busy ? "Running…" : "Run now"}
          </button>
        </header>
      </div>
    );
  }

  const finished = data.run?.finished_at
    ? new Date(data.run.finished_at).toLocaleTimeString("en-GB", {
        hour: "2-digit",
        minute: "2-digit",
        timeZone: data.settings.timezone,
      })
    : null;
  const channelCount =
    data.receipt?.channels?.filter(
      (channel) => channel.detail && !/not set up|not connected|failed|error/i.test(channel.detail),
    ).length ?? 0;
  const briefModel = data.settings.taskModels.morningBrief;

  return (
    <div className="today">
      <header className="page-head">
        <div>
          <h1>Today — Morning Brief</h1>
          <p>{data.brief.summary}</p>
          <p className="provider-note">
            Morning brief text is sent to {briefModel.provider} / {briefModel.model}.
          </p>
        </div>
        <div className="head-actions">
          <span className="pill ok">Read-only run</span>
          <button className="btn ghost" onClick={() => void runNow()} disabled={busy}>
            {busy ? "Running…" : "Run now"}
          </button>
        </div>
      </header>

      {data.dailyRun?.steps?.length ? (
        <section className="card">
          <h2>Daily run</h2>
          <ul>
            {data.dailyRun.steps.map((step) => (
              <li key={step.id} className="run-step">
                <div>
                  {step.id}: {step.status} ({step.durationMs} ms)
                  {step.error ? ` — ${step.error}` : ""}
                </div>
                {step.status === "failed" ? (
                  <button
                    className="btn ghost"
                    onClick={() =>
                      void api("/v1/run/retry", {
                        method: "POST",
                        body: JSON.stringify({ step: step.id }),
                      }).then(() => load())
                    }
                  >
                    Retry step
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
          <p className="muted">Drafts wait in Approvals. Nothing is sent or submitted.</p>
        </section>
      ) : null}

      <div className="channel-bar">
        {[
          { id: "gmail", label: "Gmail" },
          { id: "calendar", label: "Calendar" },
          { id: "whatsapp", label: "WhatsApp" },
          { id: "linkedin", label: "LinkedIn" },
        ].map((item) => {
          const connected = channels.find((channel) => channel.id === item.id)?.connected === true;
          return (
            <span key={item.id} className={connected ? "channel" : "channel off"}>
              <i /> {item.label}
            </span>
          );
        })}
        <span className="muted run-time">
          {finished ? `Last run completed at ${finished}` : "No run completed yet"}
        </span>
      </div>

      <div className="today-grid">
        <section>
          <h2>
            Needs You Today{" "}
            <span>
              {data.brief.needsYou.length} {data.brief.needsYou.length === 1 ? "item" : "items"}
            </span>
          </h2>
          {data.brief.needsYou.map((item) => {
            const role = data.roles.find((entry) => entry.id === item.relatedId);
            return (
              <article key={item.id} className="card need">
                <div>
                  <h3>{item.title}</h3>
                  <p>{item.detail}</p>
                  <div className="tags">
                    {item.kind === "followup" ? (
                      <span className="tag blue">Email draft ready</span>
                    ) : null}
                    {item.priority === "high" ? (
                      <span className="tag amber">High priority</span>
                    ) : null}
                    {item.kind === "role" && role?.cv_match != null ? (
                      <span className="tag blue">{Math.round(role.cv_match * 100)}% match</span>
                    ) : null}
                    {item.kind === "role" && role?.market ? (
                      <span className="tag green">{role.market}</span>
                    ) : null}
                    {item.kind === "interview" ? <span className="tag blue">Calendar</span> : null}
                    {item.kind === "interview" ? (
                      <span className="tag slate">Interview</span>
                    ) : null}
                  </div>
                </div>
                <div className="need-actions">
                  {item.kind === "followup" ? (
                    <details className="snooze-menu">
                      <summary className="btn ghost">Snooze</summary>
                      <div className="snooze-panel">
                        <button
                          className="btn ghost"
                          onClick={() =>
                            void api(`/v1/tasks/${item.relatedId}/snooze`, {
                              method: "POST",
                              body: JSON.stringify({}),
                            })
                              .then(() => {
                                onNotice("Follow-up snoozed until tomorrow.");
                                return load();
                              })
                              .catch((err: Error) => onNotice(err.message))
                          }
                        >
                          Until tomorrow
                        </button>
                        <input
                          type="date"
                          aria-label="Snooze until date"
                          value={snoozeDate}
                          onChange={(event) => setSnoozeDate(event.target.value)}
                        />
                        <button
                          className="btn ghost"
                          onClick={() => {
                            if (!snoozeDate) {
                              onNotice("Choose a snooze date first.");
                              return;
                            }
                            void api(`/v1/tasks/${item.relatedId}/snooze`, {
                              method: "POST",
                              body: JSON.stringify({ until: snoozeDate }),
                            })
                              .then(() => {
                                onNotice(`Follow-up snoozed until ${snoozeDate}.`);
                                return load();
                              })
                              .catch((err: Error) => onNotice(err.message));
                          }}
                        >
                          Until date
                        </button>
                      </div>
                    </details>
                  ) : null}
                  {item.kind === "role" ? (
                    <button
                      className="btn ghost"
                      onClick={() =>
                        void api(`/v1/roles/${item.relatedId}/pass`, { method: "POST" }).then(
                          () => {
                            onNotice("Role passed.");
                            return load();
                          },
                        )
                      }
                    >
                      Pass
                    </button>
                  ) : null}
                  <button
                    className="btn primary"
                    onClick={() => {
                      if (item.kind === "role" && item.relatedId) onOpenRole(item.relatedId);
                      else if (item.kind === "interview") onOpenPipeline();
                      else if (item.relatedId) onOpenApproval(item.relatedId);
                    }}
                  >
                    {item.actionLabel}
                  </button>
                </div>
              </article>
            );
          })}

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
            <p className="receipt-lead">
              {channelCount} channels synced, {data.receipt?.sent ?? 0} sent
            </p>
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
          {data.snoozed?.length ? (
            <section className="card">
              <h3>Snoozed</h3>
              <ul className="coming">
                {data.snoozed.map((task) => (
                  <li key={task.id}>
                    <span>{task.snoozed_until ?? "Later"}</span>
                    <strong>{task.detail ?? task.who ?? task.id}</strong>
                    <button
                      className="btn ghost"
                      onClick={() =>
                        void api(`/v1/tasks/${task.id}/unsnooze`, { method: "POST" })
                          .then(() => {
                            onNotice("Follow-up is back on Today.");
                            return load();
                          })
                          .catch((err: Error) => onNotice(err.message))
                      }
                    >
                      Un-snooze
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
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
