import { useState } from "react";
import { api } from "../lib/api";

export function EmptyPage({ onLoaded }: { onLoaded: () => Promise<void> }) {
  const [path, setPath] = useState("");
  const [message, setMessage] = useState<string | null>(null);

  return (
    <div>
      <header className="page-head">
        <div>
          <h1>Start your local memory</h1>
          <p>This install is empty. Import a v0.7 data folder or load the sample profile.</p>
        </div>
      </header>
      <section className="card stack">
        <button
          className="btn primary"
          onClick={() =>
            void api("/v1/seed", { method: "POST" })
              .then(() => onLoaded())
              .catch((err: Error) => setMessage(err.message))
          }
        >
          Load sample data
        </button>
        <label>
          v0.7 data folder
          <input
            value={path}
            onChange={(event) => setPath(event.target.value)}
            placeholder="/path/to/data"
          />
        </label>
        <button
          className="btn ghost"
          onClick={() =>
            void api("/v1/import/v07", { method: "POST", body: JSON.stringify({ path }) })
              .then(() => onLoaded())
              .catch((err: Error) => setMessage(err.message))
          }
        >
          Import v0.7 data
        </button>
        {message ? <p className="muted">{message}</p> : null}
      </section>
    </div>
  );
}
