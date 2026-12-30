import { useState } from "react";
import { api } from "../lib/api";
import { errorMessage } from "../lib/errors";
import { canPickFolder, pickFolder } from "../lib/folder";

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
        <label className="field">
          v0.7 data folder
          <span className="field-row">
            <input
              value={path}
              onChange={(event) => setPath(event.target.value)}
              placeholder="Folder with your v0.7 data"
            />
            {canPickFolder() ? (
              <button
                className="btn ghost"
                type="button"
                onClick={() =>
                  void pickFolder()
                    .then((selected) => {
                      if (selected) setPath(selected);
                      setMessage(null);
                    })
                    .catch((err: unknown) => setMessage(errorMessage(err, "Folder picker failed")))
                }
              >
                Choose folder
              </button>
            ) : null}
          </span>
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
