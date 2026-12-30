import { useEffect, useState } from "react";
import { api } from "../lib/api";

interface CvVariant {
  id: string;
  name: string;
  role_type: string | null;
  is_fallback: number;
}

export function CvLibraryPage() {
  const [rows, setRows] = useState<CvVariant[]>([]);
  const [name, setName] = useState("");
  const [roleType, setRoleType] = useState("");
  const [text, setText] = useState("");
  const [fallback, setFallback] = useState(false);
  const load = async () => setRows(await api<CvVariant[]>("/v1/cvs"));
  useEffect(() => {
    void load();
  }, []);
  return (
    <div>
      <header className="page-head">
        <div>
          <h1>CV library</h1>
          <p>Keep variants locally. A fit review records which CV it used and why.</p>
        </div>
      </header>
      <section className="card stack">
        <input
          placeholder="CV name"
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        <input
          placeholder="Role type, for example architect"
          value={roleType}
          onChange={(event) => setRoleType(event.target.value)}
        />
        <textarea
          placeholder="CV text"
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
        <label className="toggle">
          <span>
            <strong>Fallback CV</strong>
          </span>
          <input
            type="checkbox"
            checked={fallback}
            onChange={(event) => setFallback(event.target.checked)}
          />
        </label>
        <button
          className="btn primary"
          onClick={() =>
            void api("/v1/cvs", {
              method: "POST",
              body: JSON.stringify({ name, text, roleType, fallback }),
            }).then(() => {
              setName("");
              setRoleType("");
              setText("");
              setFallback(false);
              return load();
            })
          }
        >
          Save CV
        </button>
      </section>
      <div className="stack">
        {rows.map((row) => (
          <article key={row.id} className="card">
            <h3>{row.name}</h3>
            <p className="muted">
              {row.role_type || "Any role"}
              {row.is_fallback ? " · Fallback" : ""}
            </p>
          </article>
        ))}
      </div>
    </div>
  );
}
