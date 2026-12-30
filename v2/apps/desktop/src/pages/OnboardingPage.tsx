import { useState } from "react";
import { api } from "../lib/api";
import { errorMessage } from "../lib/errors";
import { canPickFolder, pickFolder } from "../lib/folder";

export function OnboardingPage({ onDone }: { onDone: () => Promise<void> }) {
  const [step, setStep] = useState(1);
  const [displayName, setDisplayName] = useState("");
  const [targetRoles, setTargetRoles] = useState("");
  const [localOnly, setLocalOnly] = useState(true);
  const [importPath, setImportPath] = useState("");
  const [message, setMessage] = useState<string | null>(null);

  const finish = async (mode: "empty" | "sample" | "import") => {
    try {
      await api("/v1/settings", {
        method: "PUT",
        body: JSON.stringify({
          displayName,
          targetRoles,
          localOnly,
          onboardingComplete: true,
        }),
      });
      if (mode === "sample") await api("/v1/seed", { method: "POST" });
      if (mode === "import") {
        await api("/v1/import/v07", { method: "POST", body: JSON.stringify({ path: importPath }) });
      }
      await onDone();
    } catch (err) {
      setMessage(errorMessage(err, "Could not finish setup"));
    }
  };

  return (
    <div>
      <header className="page-head">
        <div>
          <h1>Set up JobSeeker</h1>
          <p>
            Step {step} of 4. Data stays on this device except calls to the AI provider you choose,
            and those are redacted.
          </p>
        </div>
      </header>
      {step === 1 ? (
        <section className="card stack">
          <h2>Profile and target roles</h2>
          <label className="field">
            Your name
            <input value={displayName} onChange={(event) => setDisplayName(event.target.value)} />
          </label>
          <label className="field">
            Target roles
            <input
              value={targetRoles}
              onChange={(event) => setTargetRoles(event.target.value)}
              placeholder="Security architect, Dubai"
            />
          </label>
          <button className="btn primary" onClick={() => setStep(2)}>
            Continue
          </button>
        </section>
      ) : null}
      {step === 2 ? (
        <section className="card stack">
          <h2>AI provider</h2>
          <p>Choosing a local model keeps every task on this device.</p>
          <label className="toggle">
            <span>
              <strong>Use a local model only</strong>
              <em>Ollama or LM Studio. Cloud providers stay off.</em>
            </span>
            <input
              type="checkbox"
              checked={localOnly}
              onChange={(event) => setLocalOnly(event.target.checked)}
            />
          </label>
          <button className="btn primary" onClick={() => setStep(3)}>
            Continue
          </button>
        </section>
      ) : null}
      {step === 3 ? (
        <section className="card stack">
          <h2>Gmail and Calendar</h2>
          <p>
            Optional. JobSeeker asks only for read-only access: gmail.readonly and
            calendar.readonly. It never sends mail or edits events. You can connect later in
            Settings.
          </p>
          <button className="btn primary" onClick={() => setStep(4)}>
            Continue
          </button>
        </section>
      ) : null}
      {step === 4 ? (
        <section className="card stack">
          <h2>Start empty or import</h2>
          <button className="btn primary" onClick={() => void finish("empty")}>
            Start empty
          </button>
          <button className="btn ghost" onClick={() => void finish("sample")}>
            Load sample data
          </button>
          <label className="field">
            v0.7 data folder
            <span className="field-row">
              <input value={importPath} onChange={(event) => setImportPath(event.target.value)} />
              {canPickFolder() ? (
                <button
                  className="btn ghost"
                  type="button"
                  onClick={() =>
                    void pickFolder()
                      .then((selected) => {
                        if (selected) setImportPath(selected);
                      })
                      .catch((err: unknown) =>
                        setMessage(errorMessage(err, "Folder picker failed")),
                      )
                  }
                >
                  Choose folder
                </button>
              ) : null}
            </span>
          </label>
          <button className="btn ghost" onClick={() => void finish("import")}>
            Import v0.7 folder
          </button>
        </section>
      ) : null}
      {message ? <p className="banner error">{message}</p> : null}
    </div>
  );
}
