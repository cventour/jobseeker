import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { errorMessage } from "../lib/errors";

interface CvVariant {
  id: string;
  name: string;
  role_type: string | null;
  text: string;
  is_fallback: number;
  updated_at: string;
}

interface LibraryPayload {
  variants: CvVariant[];
  defaults: Record<string, string>;
  reviews: Array<{
    roleId: string;
    title: string;
    company: string;
    cvId: string | null;
    reason: string | null;
  }>;
}

export function CvLibraryPage() {
  const [data, setData] = useState<LibraryPayload | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [roleType, setRoleType] = useState("");
  const [text, setText] = useState("");
  const [roleDraft, setRoleDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const load = async () => {
    const payload = await api<LibraryPayload>("/v1/cvs");
    setData(payload);
    setSelectedId((current) => current ?? payload.variants[0]?.id ?? null);
  };
  useEffect(() => {
    void load().catch((err: unknown) => setError(errorMessage(err, "Could not load CVs")));
  }, []);

  const selected = data?.variants.find((variant) => variant.id === selectedId) ?? null;
  const fallback = data?.variants.find((variant) => variant.is_fallback === 1);

  const saveDefaults = async (defaults: Record<string, string>, fallbackId?: string) => {
    try {
      await api("/v1/settings", { method: "PUT", body: JSON.stringify({ cvDefaults: defaults }) });
      if (fallbackId) {
        const variant = data?.variants.find((item) => item.id === fallbackId);
        if (variant) {
          await api("/v1/cvs", {
            method: "POST",
            body: JSON.stringify({
              id: variant.id,
              name: variant.name,
              text: variant.text,
              roleType: variant.role_type,
              fallback: true,
            }),
          });
        }
      }
      await load();
    } catch (err) {
      setError(errorMessage(err, "Could not save CV defaults"));
    }
  };

  if (!data) return <p className="muted pad">Loading CV library…</p>;

  return (
    <div>
      <header className="page-head">
        <div>
          <h1>CV library</h1>
          <p>Keep variants locally. A fit review records which CV it used and why.</p>
        </div>
      </header>
      {error ? <p className="banner error">{error}</p> : null}
      <section className="card stack">
        <h2>Add a CV</h2>
        <label className="field">
          Name <span className="req">Required</span>
          <input value={name} onChange={(event) => setName(event.target.value)} />
        </label>
        <label className="field">
          Role type <span className="opt">Optional</span>
          <input value={roleType} onChange={(event) => setRoleType(event.target.value)} />
        </label>
        <label className="field">
          CV text <span className="req">Required</span>
          <textarea value={text} onChange={(event) => setText(event.target.value)} />
        </label>
        <button
          className="btn primary"
          onClick={() =>
            void api("/v1/cvs", {
              method: "POST",
              body: JSON.stringify({ name, text, roleType, fallback: data.variants.length === 0 }),
            })
              .then(() => {
                setName("");
                setRoleType("");
                setText("");
                return load();
              })
              .catch((err: unknown) => setError(errorMessage(err, "Could not save the CV")))
          }
        >
          Save CV
        </button>
      </section>
      <table className="data-table">
        <thead>
          <tr>
            <th>Name</th>
            <th>Role types</th>
            <th>Default / fallback</th>
            <th>Updated</th>
          </tr>
        </thead>
        <tbody>
          {data.variants.map((variant) => (
            <tr
              key={variant.id}
              className={selected?.id === variant.id ? "active" : ""}
              onClick={() => setSelectedId(variant.id)}
            >
              <td>{variant.name}</td>
              <td>{variant.role_type || "Any role"}</td>
              <td>
                {Object.entries(data.defaults)
                  .filter(([, id]) => id === variant.id)
                  .map(([type]) => type)
                  .join(", ") || (variant.is_fallback ? "Fallback" : "—")}
              </td>
              <td>{variant.updated_at?.slice(0, 10) ?? "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <section className="card stack">
        <h2>Default CV per role type</h2>
        {Object.entries(data.defaults).map(([type, id]) => (
          <label key={type} className="field">
            {type}
            <select
              value={id}
              onChange={(event) =>
                void saveDefaults({ ...data.defaults, [type]: event.target.value })
              }
            >
              {data.variants.map((variant) => (
                <option key={variant.id} value={variant.id}>
                  {variant.name}
                </option>
              ))}
            </select>
          </label>
        ))}
        <div className="field-row">
          <input
            value={roleDraft}
            onChange={(event) => setRoleDraft(event.target.value)}
            placeholder="Role type"
          />
          <button
            className="btn ghost"
            type="button"
            onClick={() => {
              const type = roleDraft.trim();
              if (!type || !data.variants[0]) return;
              setRoleDraft("");
              void saveDefaults({ ...data.defaults, [type]: data.variants[0].id });
            }}
          >
            Add role type
          </button>
        </div>
        <label className="field">
          Fallback CV
          <select
            value={fallback?.id ?? ""}
            onChange={(event) => void saveDefaults(data.defaults, event.target.value)}
          >
            <option value="">Choose a fallback</option>
            {data.variants.map((variant) => (
              <option key={variant.id} value={variant.id}>
                {variant.name}
              </option>
            ))}
          </select>
        </label>
      </section>
      {selected ? (
        <section className="card">
          <h2>Preview</h2>
          <pre className="preview">{selected.text}</pre>
        </section>
      ) : null}
      <section className="card">
        <h2>Picked in fit review</h2>
        {data.reviews.length === 0 ? (
          <p className="muted">No fit review has chosen a CV yet.</p>
        ) : null}
        <ul>
          {data.reviews.map((review) => (
            <li key={review.roleId}>
              {review.title} at {review.company}:{" "}
              {data.variants.find((variant) => variant.id === review.cvId)?.name ?? "Profile CV"} —{" "}
              {review.reason}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
