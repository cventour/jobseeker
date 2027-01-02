import { useState } from "react";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { api } from "../lib/api";
import { errorMessage } from "../lib/errors";
import { canPickFolder, pickFolder } from "../lib/folder";

const STEPS = ["Profile", "AI provider", "Gmail & Calendar", "Your data"];
const CLOUD = [
  {
    id: "anthropic",
    label: "Anthropic",
    provider: "anthropic",
    baseUrl: "",
    model: "claude-sonnet-4",
  },
  { id: "openai", label: "OpenAI", provider: "openai", baseUrl: "", model: "gpt-4.1" },
  {
    id: "xai",
    label: "xAI",
    provider: "openai-compatible",
    baseUrl: "https://api.x.ai/v1",
    model: "grok-3",
  },
  {
    id: "google",
    label: "Google",
    provider: "openai-compatible",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    model: "gemini-2.0-flash",
  },
  {
    id: "openrouter",
    label: "OpenRouter",
    provider: "openai-compatible",
    baseUrl: "https://openrouter.ai/api/v1",
    model: "openai/gpt-4.1",
  },
] as const;

export function OnboardingPage({ onDone }: { onDone: () => Promise<void> }) {
  const [step, setStep] = useState(1);
  const [displayName, setDisplayName] = useState("");
  const [title, setTitle] = useState("");
  const [roleDraft, setRoleDraft] = useState("");
  const [roles, setRoles] = useState<string[]>([]);
  const [locations, setLocations] = useState("");
  const [workMode, setWorkMode] = useState("hybrid");
  const [cvName, setCvName] = useState("");
  const [cvText, setCvText] = useState("");
  const [localOnly, setLocalOnly] = useState(true);
  const [runtime, setRuntime] = useState<"ollama" | "lmstudio" | "openai-compatible">("ollama");
  const [endpoint, setEndpoint] = useState("http://127.0.0.1:11434/v1");
  const [model, setModel] = useState("llama3.1");
  const [cloudId, setCloudId] = useState<(typeof CLOUD)[number]["id"]>("anthropic");
  const [apiKey, setApiKey] = useState("");
  const [clientId, setClientId] = useState("");
  const [clientSecret, setClientSecret] = useState("");
  const [dataMode, setDataMode] = useState<"empty" | "sample" | "import">("empty");
  const [importPath, setImportPath] = useState("");
  const [found, setFound] = useState<string[] | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<string | null>(null);
  const [testFailed, setTestFailed] = useState(false);
  const [cvError, setCvError] = useState<string | null>(null);

  const cloud = CLOUD.find((item) => item.id === cloudId) ?? CLOUD[0];

  const addRole = () => {
    const next = roleDraft.trim();
    if (!next || roles.includes(next)) return;
    setRoles([...roles, next]);
    setRoleDraft("");
  };

  const saveProfile = async () => {
    await api("/v1/settings", {
      method: "PUT",
      body: JSON.stringify({
        displayName,
        targetRoles: roles.join(", "),
        localOnly,
      }),
    });
    await api("/v1/profile", {
      method: "PUT",
      body: JSON.stringify({
        displayName: displayName || undefined,
        cvFilename: cvName || undefined,
        cvText: cvText || undefined,
        title,
        locations,
        workMode,
      }),
    });
  };

  const saveProviderChoice = async () => {
    if (localOnly) {
      await api("/v1/settings", {
        method: "PUT",
        body: JSON.stringify({
          localOnly: true,
          providers: { [runtime]: { enabled: true, baseUrl: endpoint } },
          taskModels: {
            cvFit: { provider: runtime, model, tier: "strong" },
            morningBrief: { provider: runtime, model, tier: "fast" },
            draft: { provider: runtime, model, tier: "strong" },
          },
        }),
      });
      return;
    }
    if (apiKey.trim()) {
      await api("/v1/settings/keys", {
        method: "PUT",
        body: JSON.stringify({ provider: cloud.provider, apiKey: apiKey.trim() }),
      });
      setApiKey("");
    }
    await api("/v1/settings", {
      method: "PUT",
      body: JSON.stringify({
        localOnly: false,
        providers: {
          [cloud.provider]: {
            enabled: true,
            ...(cloud.baseUrl ? { baseUrl: cloud.baseUrl } : {}),
          },
        },
        taskModels: {
          cvFit: { provider: cloud.provider, model, tier: "strong" },
          morningBrief: { provider: cloud.provider, model, tier: "fast" },
          draft: { provider: cloud.provider, model, tier: "strong" },
        },
      }),
    });
  };

  const testProvider = async () => {
    setTestResult(null);
    setTestFailed(false);
    try {
      await saveProviderChoice();
      await api("/v1/providers/test", {
        method: "POST",
        body: JSON.stringify({
          provider: localOnly ? runtime : cloud.provider,
          baseUrl: localOnly ? endpoint : cloud.baseUrl || undefined,
        }),
      });
      setTestResult("Connection succeeded.");
    } catch (err) {
      setTestFailed(true);
      setTestResult(errorMessage(err, "Connection failed"));
    }
  };

  const leaveProviderStep = async () => {
    try {
      await saveProviderChoice();
      if (testFailed) return;
      setStep(3);
    } catch (err) {
      setMessage(errorMessage(err, "Could not save the AI provider"));
    }
  };

  const [connectError, setConnectError] = useState<{ id: string; text: string } | null>(null);
  const connect = async (connector: "gmail" | "calendar") => {
    setConnectError(null);
    try {
      await api("/v1/settings", {
        method: "PUT",
        body: JSON.stringify({ googleClientId: clientId }),
      });
      if (clientSecret.trim()) {
        await api("/v1/settings/google-secret", {
          method: "PUT",
          body: JSON.stringify({ clientSecret: clientSecret.trim() }),
        });
        setClientSecret("");
      }
      const started = await api<{ authUrl: string }>(`/v1/connectors/${connector}/connect`, {
        method: "POST",
      });
      window.open(started.authUrl, "_blank", "noopener");
    } catch (err) {
      setConnectError({ id: connector, text: errorMessage(err, "Could not start Google sign-in") });
    }
  };

  const checkFolder = async (folder: string) => {
    const report = await api<{ files: string[] }>(
      `/v1/import/v07?path=${encodeURIComponent(folder)}`,
    );
    setFound(report.files);
  };

  const finish = async () => {
    try {
      await saveProfile();
      await saveProviderChoice();
      await api("/v1/settings", {
        method: "PUT",
        body: JSON.stringify({ onboardingComplete: true, localOnly }),
      });
      if (dataMode === "sample") await api("/v1/seed", { method: "POST" });
      if (dataMode === "import") {
        await api("/v1/import/v07", { method: "POST", body: JSON.stringify({ path: importPath }) });
      }
      await onDone();
    } catch (err) {
      setMessage(errorMessage(err, "Could not finish setup"));
    }
  };

  return (
    <div className="wizard">
      <header className="page-head">
        <div>
          <h1>Set up JobSeeker</h1>
          <p>
            Data stays on this device except calls to the AI provider you choose, which are redacted
            unless you turn redaction off for that provider.
          </p>
        </div>
      </header>
      <ol className="steps">
        {STEPS.map((label, index) => (
          <li
            key={label}
            className={step === index + 1 ? "active" : step > index + 1 ? "done" : ""}
          >
            {index + 1} {label}
          </li>
        ))}
      </ol>

      {step === 1 ? (
        <section className="card stack">
          <h2>Profile</h2>
          <label className="field">
            Your name <span className="req">Required</span>
            <input value={displayName} onChange={(event) => setDisplayName(event.target.value)} />
          </label>
          <label className="field">
            Current title <span className="opt">Optional</span>
            <input value={title} onChange={(event) => setTitle(event.target.value)} />
          </label>
          <label className="field">
            Target roles <span className="req">Required</span>
            <span className="field-row">
              <input
                value={roleDraft}
                onChange={(event) => setRoleDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    addRole();
                  }
                }}
                placeholder="Security architect"
              />
              <button className="btn ghost" type="button" onClick={addRole}>
                Add
              </button>
            </span>
          </label>
          <div className="chips">
            {roles.map((role) => (
              <button
                key={role}
                type="button"
                className="chip"
                onClick={() => setRoles(roles.filter((item) => item !== role))}
              >
                {role} ×
              </button>
            ))}
          </div>
          <label className="field">
            Locations <span className="opt">Optional</span>
            <input
              value={locations}
              onChange={(event) => setLocations(event.target.value)}
              placeholder="Dubai, Remote"
            />
          </label>
          <label className="field">
            Work mode
            <select value={workMode} onChange={(event) => setWorkMode(event.target.value)}>
              <option value="remote">Remote</option>
              <option value="hybrid">Hybrid</option>
              <option value="onsite">On-site</option>
            </select>
          </label>
          <label className="field">
            CV <span className="opt">Optional</span>
            <input
              type="file"
              accept=".txt,.md"
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (!file) return;
                const lower = file.name.toLowerCase();
                if (!lower.endsWith(".txt") && !lower.endsWith(".md")) {
                  setCvError("Upload a .txt or .md CV. PDF and DOCX are not read yet.");
                  setCvName("");
                  setCvText("");
                  return;
                }
                setCvError(null);
                setCvName(file.name);
                void file.text().then((text) => {
                  if (text.includes("\u0000")) {
                    setCvError("That file is not plain text, so it was not saved.");
                    setCvText("");
                    return;
                  }
                  setCvText(text);
                });
              }}
            />
          </label>
          {cvError ? <p className="banner error">{cvError}</p> : null}
          <button
            className="btn primary"
            disabled={!displayName.trim() || roles.length === 0}
            onClick={() => setStep(2)}
          >
            Continue
          </button>
        </section>
      ) : null}

      {step === 2 ? (
        <section className="stack">
          <div className="choice-grid">
            <button
              type="button"
              className={localOnly ? "card choice active" : "card choice"}
              onClick={() => setLocalOnly(true)}
            >
              <h2>Local model</h2>
              <p>
                Ollama, LM Studio, or a local OpenAI-compatible endpoint. Nothing leaves this
                device.
              </p>
            </button>
            <button
              type="button"
              className={!localOnly ? "card choice active" : "card choice"}
              onClick={() => {
                setLocalOnly(false);
                setModel(cloud.model);
              }}
            >
              <h2>Cloud provider</h2>
              <p>
                Anthropic, OpenAI, xAI, Google, or OpenRouter. The key stays in the OS keychain.
              </p>
            </button>
          </div>
          {localOnly ? (
            <div className="card stack">
              <label className="field">
                Runtime
                <select
                  value={runtime}
                  onChange={(event) => {
                    const next = event.target.value as typeof runtime;
                    setRuntime(next);
                    setEndpoint(
                      next === "ollama" ? "http://127.0.0.1:11434/v1" : "http://127.0.0.1:1234/v1",
                    );
                  }}
                >
                  <option value="ollama">Ollama</option>
                  <option value="lmstudio">LM Studio</option>
                  <option value="openai-compatible">OpenAI-compatible local</option>
                </select>
              </label>
              <label className="field">
                Endpoint
                <input value={endpoint} onChange={(event) => setEndpoint(event.target.value)} />
              </label>
              <label className="field">
                Model
                <input value={model} onChange={(event) => setModel(event.target.value)} />
              </label>
              <button className="btn ghost" type="button" onClick={() => void testProvider()}>
                Test connection
              </button>
            </div>
          ) : (
            <div className="card stack">
              <label className="field">
                Provider
                <select
                  value={cloudId}
                  onChange={(event) => {
                    const next = event.target.value as typeof cloudId;
                    const choice = CLOUD.find((item) => item.id === next) ?? CLOUD[0];
                    setCloudId(next);
                    setModel(choice.model);
                  }}
                >
                  {CLOUD.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                API key
                <input
                  type="password"
                  value={apiKey}
                  onChange={(event) => setApiKey(event.target.value)}
                />
              </label>
              <label className="field">
                Model
                <input value={model} onChange={(event) => setModel(event.target.value)} />
              </label>
              <p className="muted">
                Data stays on this device except calls to the AI provider you choose, which are
                redacted unless you turn redaction off for that provider.
              </p>
              <button className="btn ghost" type="button" onClick={() => void testProvider()}>
                Test key
              </button>
            </div>
          )}
          {testResult ? (
            <p className={testFailed ? "banner error" : "banner"}>{testResult}</p>
          ) : null}
          <div className="field-row">
            <button className="btn ghost" type="button" onClick={() => setStep(1)}>
              Back
            </button>
            <button className="btn ghost" type="button" onClick={() => void leaveProviderStep()}>
              Set up later
            </button>
            <button className="btn primary" type="button" onClick={() => void leaveProviderStep()}>
              Continue
            </button>
          </div>
        </section>
      ) : null}

      {step === 3 ? (
        <section className="stack">
          <div className="card stack">
            <h2>Gmail and Calendar</h2>
            <p className="muted">
              Sign in to Google in the JobSeeker browser. JobSeeker reads the inbox list and the
              calendar agenda. It never sends mail, opens a message, or edits an event.
            </p>
            <button
              className="btn ghost"
              type="button"
              onClick={() =>
                void api("/v1/browser/google", { method: "POST" })
                  .then(() => setConnectError(null))
                  .catch((err: unknown) =>
                    setConnectError({
                      id: "gmail",
                      text: errorMessage(err, "Could not open the JobSeeker browser"),
                    }),
                  )
              }
            >
              Sign in to Google in the JobSeeker browser
            </button>
            {connectError?.id === "gmail" ? (
              <p className="banner error">{connectError.text}</p>
            ) : null}
          </div>
          <details className="card stack">
            <summary>Advanced: use Google API</summary>
            <p className="muted">
              Optional. Create a Desktop OAuth client only if you want the Google API instead of the
              browser profile.
            </p>
            <label className="field">
              Client id
              <input value={clientId} onChange={(event) => setClientId(event.target.value)} />
            </label>
            <label className="field">
              Client secret <span className="opt">Optional</span>
              <input
                type="password"
                value={clientSecret}
                onChange={(event) => setClientSecret(event.target.value)}
              />
            </label>
            <button className="btn ghost" type="button" onClick={() => void connect("gmail")}>
              Connect Gmail with Google API
            </button>
            <button className="btn ghost" type="button" onClick={() => void connect("calendar")}>
              Connect Calendar with Google API
            </button>
            {connectError?.id === "calendar" ? (
              <p className="banner error">{connectError.text}</p>
            ) : null}
          </details>
          <div className="field-row">
            <button className="btn ghost" type="button" onClick={() => setStep(2)}>
              Back
            </button>
            <button
              className="btn ghost"
              type="button"
              onClick={() => {
                setConnectError(null);
                setStep(4);
              }}
            >
              Skip for now
            </button>
            <button className="btn primary" type="button" onClick={() => setStep(4)}>
              Continue
            </button>
          </div>
        </section>
      ) : null}

      {step === 4 ? (
        <section className="stack">
          <div className="choice-grid">
            <button
              type="button"
              className={dataMode === "empty" ? "card choice active" : "card choice"}
              onClick={() => setDataMode("empty")}
            >
              <h2>Start empty</h2>
              <p>Begin with no roles, contacts, or sample records.</p>
            </button>
            <button
              type="button"
              className={dataMode === "sample" ? "card choice active" : "card choice"}
              onClick={() => setDataMode("sample")}
            >
              <h2>Load sample data</h2>
              <p>Add example roles and a sample CV. Your setup choices stay as you left them.</p>
            </button>
            <button
              type="button"
              className={dataMode === "import" ? "card choice active" : "card choice"}
              onClick={() => setDataMode("import")}
            >
              <h2>Import v0.7</h2>
              <p>Read an existing JobSeeker data folder.</p>
            </button>
          </div>
          {dataMode === "import" ? (
            <div className="card stack">
              <label className="field">
                v0.7 data folder
                <span className="field-row">
                  <input
                    value={importPath}
                    onChange={(event) => setImportPath(event.target.value)}
                  />
                  {canPickFolder() ? (
                    <button
                      className="btn ghost"
                      type="button"
                      onClick={() =>
                        void pickFolder()
                          .then((selected) => {
                            if (!selected) return;
                            setImportPath(selected);
                            return checkFolder(selected);
                          })
                          .catch((err: unknown) =>
                            setMessage(errorMessage(err, "Folder picker failed")),
                          )
                      }
                    >
                      Choose folder
                    </button>
                  ) : null}
                  <button
                    className="btn ghost"
                    type="button"
                    onClick={() =>
                      void checkFolder(importPath).catch((err: unknown) =>
                        setMessage(errorMessage(err, "Could not check that folder")),
                      )
                    }
                  >
                    Check folder
                  </button>
                </span>
              </label>
              {found ? (
                <p>{found.length ? `Found: ${found.join(", ")}` : "No v0.7 files found."}</p>
              ) : null}
            </div>
          ) : null}
          <section className="card">
            <h2>Summary</h2>
            <p>Name: {displayName || "Not set"}</p>
            <p>Title: {title || "Not set"}</p>
            <p>Target roles: {roles.join(", ") || "None"}</p>
            <p>Locations: {locations || "Not set"}</p>
            <p>Work mode: {workMode}</p>
            <p>AI: {localOnly ? `Local model (${runtime})` : cloud.label}</p>
            <p>
              Data:{" "}
              {dataMode === "empty"
                ? "Start empty"
                : dataMode === "sample"
                  ? "Sample data"
                  : "Import v0.7"}
            </p>
          </section>
          <div className="field-row">
            <button className="btn ghost" type="button" onClick={() => setStep(3)}>
              Back
            </button>
            <button className="btn primary" type="button" onClick={() => void finish()}>
              Finish
            </button>
          </div>
        </section>
      ) : null}
      {message ? <p className="banner error">{message}</p> : null}
      {testFailed ? (
        <ConfirmDialog
          title="The connection test failed"
          body="The provider and key are saved. Continue with these settings anyway?"
          confirmLabel="Continue anyway"
          onCancel={() => setTestFailed(false)}
          onConfirm={() => {
            setTestFailed(false);
            setStep(3);
          }}
        />
      ) : null}
    </div>
  );
}
