import { useEffect, useMemo, useState } from "react";
import { api } from "../lib/api";

interface Role {
  id: string;
  title: string;
  company_name: string;
  location: string | null;
  work_mode: string | null;
  cv_match: number | null;
  source: string | null;
  job_url: string | null;
  found_date: string | null;
  live: number;
  duplicate_of: string | null;
}

interface Fit {
  matchPercent: number;
  verdict: string;
  breakdown: { label: string; detail: string; score: number }[];
  strengths: string[];
  gaps: string[];
  recommendedCv: string;
  recommendedCvReason: string;
  duplicateNote?: string;
}

export function RolesPage({
  selectedId,
  onSelect,
}: {
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  const [roles, setRoles] = useState<Role[]>([]);
  const [filter, setFilter] = useState<"all" | "saved" | "remote">("all");
  const [q, setQ] = useState("");
  const [detail, setDetail] = useState<{ role: Role; fit: Fit | null } | null>(null);
  const [providerNote, setProviderNote] = useState("mock / mock-strong");

  const load = async () => {
    const params = new URLSearchParams();
    if (filter === "saved") params.set("saved", "1");
    if (filter === "remote") params.set("remote", "1");
    if (q) params.set("q", q);
    const list = await api<Role[]>(`/v1/roles?${params.toString()}`);
    setRoles(list);
    const id = selectedId ?? list[0]?.id;
    if (id) {
      onSelect(id);
      setDetail(await api(`/v1/roles/${id}`));
    }
    const settings = await api<{ settings: { taskModels: { cvFit: { provider: string; model: string } } } }>(
      "/v1/settings",
    );
    const choice = settings.settings.taskModels.cvFit;
    setProviderNote(`${choice.provider} / ${choice.model}`);
  };

  useEffect(() => {
    void load();
    // load closes over the latest filter state; onSelect is a stable parent setter.
  }, [filter, q, selectedId]);

  const fit = detail?.fit;
  const match = fit?.matchPercent ?? Math.round((detail?.role.cv_match ?? 0) * 100);
  const selected = useMemo(() => detail?.role, [detail]);

  return (
    <div className="roles">
      <header className="page-head">
        <div>
          <h1>Role Detail & CV Fit Review</h1>
          <p>See why a role fits, which CV to use, and anything you should check first.</p>
        </div>
        {selected?.job_url ? (
          <a className="btn ghost" href={selected.job_url} target="_blank" rel="noreferrer">
            View job posting
          </a>
        ) : (
          <button className="btn ghost">View job posting</button>
        )}
      </header>

      <div className="roles-grid">
        <aside className="card scored">
          <div className="scored-head">
            <h2>Scored Roles</h2>
            <span>{roles.length} roles</span>
          </div>
          <div className="filters">
            {(
              [
                ["all", "All"],
                ["saved", "Saved"],
                ["remote", "Remote"],
              ] as const
            ).map(([id, label]) => (
              <button key={id} className={filter === id ? "chip active" : "chip"} onClick={() => setFilter(id)}>
                {label}
              </button>
            ))}
          </div>
          <input
            className="search"
            placeholder="Search roles or keywords"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          <div className="role-list">
            {roles.map((role) => (
              <button
                key={role.id}
                className={role.id === selected?.id ? "role-item active" : "role-item"}
                onClick={() => onSelect(role.id)}
              >
                <strong>
                  {Math.round((role.cv_match ?? 0) * 100)}% · {role.title}
                </strong>
                <span>
                  {role.company_name}
                  <br />
                  {role.location}
                </span>
              </button>
            ))}
          </div>
        </aside>

        {selected ? (
          <section className="role-detail">
            <h2 className="role-title">{selected.title}</h2>
            <p className="muted">
              {selected.company_name} · {selected.location} · Posted 2 days ago
            </p>
            <div className="tags">
              <span className="tag green">Live job posting</span>
              <span className="tag green">{fit?.duplicateNote ?? "No duplicate found"}</span>
              <span className="muted small">Source: {selected.source ?? "manual"}</span>
            </div>
            <p className="provider-note">CV fit review sends role and CV text to {providerNote}.</p>

            <div className="card match-card">
              <div className="match-score">
                <strong>{match}%</strong>
                <span>CV match</span>
                <em>{fit?.verdict ?? "Review pending"}</em>
              </div>
              <div className="bars">
                <h3>Match Breakdown</h3>
                {(fit?.breakdown ?? []).map((row) => (
                  <div key={row.label} className="bar-row">
                    <div>
                      <strong>{row.label}</strong>
                      <span>{row.detail}</span>
                    </div>
                    <b>{row.score}%</b>
                    <i style={{ width: `${row.score}%` }} />
                  </div>
                ))}
              </div>
            </div>

            <div className="two">
              <section className="card">
                <h3>Key Strengths</h3>
                <ul>
                  {(fit?.strengths ?? []).map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </section>
              <section className="card">
                <h3>Gaps & Considerations</h3>
                <ul>
                  {(fit?.gaps ?? []).map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </section>
            </div>

            <section className="card cv-row">
              <div>
                <span className="muted small">Recommended CV</span>
                <strong className="cv-name">{fit?.recommendedCv ?? "Security Architecture CV"}</strong>
                <p>{fit?.recommendedCvReason ?? "Best match for this role's architecture and cloud requirements."}</p>
              </div>
              <button className="btn ghost">Change CV</button>
            </section>

            <footer className="role-foot">
              <p>You approve every application before it is submitted.</p>
              <div>
                <button
                  className="btn ghost"
                  onClick={() => void api(`/v1/roles/${selected.id}/save`, { method: "POST" }).then(load)}
                >
                  Save for Later
                </button>
                <button
                  className="btn primary"
                  onClick={() =>
                    void api("/v1/outbound", {
                      method: "POST",
                      body: JSON.stringify({
                        kind: "apply",
                        channel: "careers",
                        recipient: selected.company_name,
                        subject: selected.title,
                        body: `Draft application for ${selected.title} at ${selected.company_name}.`,
                        relatedId: selected.id,
                        summary: `Job application · ${selected.company_name} · ${selected.title}`,
                      }),
                    })
                  }
                >
                  Prepare Tailored Draft
                </button>
              </div>
            </footer>
          </section>
        ) : null}
      </div>
    </div>
  );
}
