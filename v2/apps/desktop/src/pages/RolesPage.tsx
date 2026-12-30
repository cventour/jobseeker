import { useEffect, useMemo, useState } from "react";
import { api } from "../lib/api";
import { ensureRedactionAck } from "../lib/redaction";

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
  cv_id: string | null;
  cv_reason: string | null;
}

function postedLabel(foundDate: string | null): string {
  if (!foundDate) return "Posting date unknown";
  const found = new Date(`${foundDate}T00:00:00Z`);
  if (Number.isNaN(found.getTime())) return `Found ${foundDate}`;
  const days = Math.max(0, Math.round((Date.now() - found.getTime()) / 86400000));
  if (days === 0) return "Posted today";
  if (days === 1) return "Posted 1 day ago";
  return `Posted ${days} days ago`;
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
  onOpenApproval,
  onNotice,
}: {
  selectedId: string | null;
  onSelect: (id: string) => void;
  onOpenApproval: (id: string) => void;
  onNotice: (message: string) => void;
}) {
  const [roles, setRoles] = useState<Role[]>([]);
  const [filter, setFilter] = useState<"all" | "saved" | "remote">("all");
  const [q, setQ] = useState("");
  const [detail, setDetail] = useState<{ role: Role; fit: Fit | null } | null>(null);
  const [providerNote, setProviderNote] = useState("the selected provider");
  const [cvName, setCvName] = useState("Security Architecture CV");
  const [library, setLibrary] = useState<Array<{ id: string; name: string }>>([]);
  const [reviewing, setReviewing] = useState(false);
  const [reviewError, setReviewError] = useState<string | null>(null);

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
    const settings = await api<{
      settings: { taskModels: { cvFit: { provider: string; model: string } } };
      profile: { cv_filename: string | null };
    }>("/v1/settings");
    const choice = settings.settings.taskModels.cvFit;
    setProviderNote(`${choice.provider} / ${choice.model}`);
    setCvName(settings.profile.cv_filename || "Security Architecture CV");
    const libraryPayload = await api<{ variants: Array<{ id: string; name: string }> }>("/v1/cvs");
    setLibrary(libraryPayload.variants);
  };

  const libraryName = (id: string | null) => library.find((cv) => cv.id === id)?.name ?? null;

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
        {selected?.job_url && /^https?:\/\//.test(selected.job_url) ? (
          <a className="btn ghost" href={selected.job_url} target="_blank" rel="noreferrer">
            View job posting
          </a>
        ) : (
          <button className="btn ghost" disabled>
            View job posting
          </button>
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
              <button
                key={id}
                className={filter === id ? "chip active" : "chip"}
                onClick={() => setFilter(id)}
              >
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
              {selected.company_name} · {selected.location} · {postedLabel(selected.found_date)}
            </p>
            <div className="tags">
              <span className="tag green">
                {selected.live ? "Live job posting" : "Posting not rechecked"}
              </span>
              <span className="tag green">{fit?.duplicateNote ?? "No duplicate found"}</span>
              <span className="muted small">Source: {selected.source ?? "manual"}</span>
            </div>
            <p className="provider-note">CV fit review sends role and CV text to {providerNote}.</p>
            <button
              className="btn primary"
              disabled={reviewing}
              onClick={() => {
                setReviewing(true);
                setReviewError(null);
                void ensureRedactionAck({ task: "cvFit", roleId: selected.id })
                  .then(() => api(`/v1/roles/${selected.id}/review`, { method: "POST" }))
                  .then(() => {
                    onNotice(`CV fit review finished using ${providerNote}.`);
                    return load();
                  })
                  .catch((err: Error) => setReviewError(err.message))
                  .finally(() => setReviewing(false));
              }}
            >
              {reviewing ? "Reviewing…" : fit ? "Run CV fit review again" : "Run CV fit review"}
            </button>
            {reviewError ? <p className="banner error">{reviewError}</p> : null}
            <p className="muted">
              CV used:{" "}
              {selected.cv_reason
                ? `${libraryName(selected.cv_id) ?? cvName} — ${selected.cv_reason}`
                : "Not reviewed yet"}
            </p>
            <ChangeCv
              roleId={selected.id}
              currentId={selected.cv_id}
              onChanged={() => void load()}
            />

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
                {fit ? (
                  <>
                    <strong className="cv-name">{fit.recommendedCv}</strong>
                    <p>{fit.recommendedCvReason}</p>
                  </>
                ) : (
                  <>
                    <strong className="cv-name">Review pending</strong>
                    <p>Run a CV fit review to see which CV to use for this role.</p>
                  </>
                )}
              </div>
              <label className="field">
                CV filename
                <span className="field-row">
                  <input
                    value={cvName}
                    onChange={(event) => setCvName(event.target.value)}
                    aria-label="CV filename"
                  />
                  <button
                    className="btn ghost"
                    onClick={() => {
                      const next = cvName.trim();
                      if (!next) return;
                      void api("/v1/profile", {
                        method: "PUT",
                        body: JSON.stringify({ cvFilename: next }),
                      }).then(() => {
                        onNotice(`CV set to ${next}.`);
                      });
                    }}
                  >
                    Save CV name
                  </button>
                </span>
              </label>
            </section>

            <footer className="role-foot">
              <p>You approve every application before it is submitted.</p>
              <div>
                <button
                  className="btn ghost"
                  onClick={() =>
                    void api(`/v1/roles/${selected.id}/save`, { method: "POST" }).then(load)
                  }
                >
                  Save for Later
                </button>
                <button
                  className="btn primary"
                  onClick={() =>
                    void api<{ approval: { id: string }; created: boolean }>(
                      `/v1/roles/${selected.id}/draft`,
                      {
                        method: "POST",
                      },
                    ).then((result) => {
                      onNotice(
                        result.created
                          ? "Draft queued for your approval. Nothing was sent."
                          : "A draft for this role is already waiting for you.",
                      );
                      onOpenApproval(result.approval.id);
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

function ChangeCv({
  roleId,
  currentId,
  onChanged,
}: {
  roleId: string;
  currentId: string | null;
  onChanged: () => void;
}) {
  const [cvs, setCvs] = useState<Array<{ id: string; name: string }>>([]);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    void api<{ variants: Array<{ id: string; name: string }> }>("/v1/cvs").then((payload) =>
      setCvs(payload.variants),
    );
  }, []);
  if (cvs.length === 0) return null;
  return (
    <label className="field">
      Change CV
      <select
        value={currentId ?? ""}
        onChange={(event) =>
          void api(`/v1/roles/${roleId}/cv`, {
            method: "POST",
            body: JSON.stringify({ cvId: event.target.value }),
          })
            .then(() => {
              setError(null);
              onChanged();
            })
            .catch((err: Error) => setError(err.message))
        }
      >
        <option value="">Choose a CV</option>
        {cvs.map((cv) => (
          <option key={cv.id} value={cv.id}>
            {cv.name}
          </option>
        ))}
      </select>
      {error ? <span className="banner error">{error}</span> : null}
    </label>
  );
}
