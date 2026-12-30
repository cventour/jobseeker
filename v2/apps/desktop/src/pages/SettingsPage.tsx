import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { errorMessage } from "../lib/errors";
import {
  cachedSettings,
  prefetchSettings,
  rememberSettings,
  type SettingsPayload,
} from "../lib/settings-cache";

const PROVIDERS = ["anthropic", "openai", "openai-compatible", "ollama", "lmstudio"] as const;

export function SettingsPage({
  active = true,
  onImported,
}: {
  active?: boolean;
  onImported?: () => Promise<void>;
}) {
  const [data, setData] = useState<SettingsPayload | null>(() => cachedSettings());
  const [keys, setKeys] = useState<Record<string, string>>({});
  const [keysPresent, setKeysPresent] = useState<Record<string, boolean> | null>(null);
  const [keysFailed, setKeysFailed] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [keyError, setKeyError] = useState<string | null>(null);
  const [importPath, setImportPath] = useState("");
  const [importError, setImportError] = useState<string | null>(null);
  const [manual, setManual] = useState({ company: "", title: "", jobUrl: "" });
  const [browserDetail, setBrowserDetail] = useState<string | null>(null);
  const [connectors, setConnectors] = useState<
    Array<{
      id: string;
      label: string;
      connected: boolean;
      scopes?: string[];
      lastSync?: string | null;
      detail: string;
    }>
  >([]);
  const [clientId, setClientId] = useState("");
  const desktopPicker = "__TAURI_INTERNALS__" in window;

  const loadKeys = async () => {
    const result = await api<{ keysPresent: Record<string, boolean> }>(
      "/v1/settings/keys?refresh=1",
    );
    setKeysPresent((previous) => {
      if (
        previous &&
        Object.keys(result.keysPresent).some(
          (provider) => previous[provider] && !result.keysPresent[provider],
        )
      ) {
        setSaved((current) => (current === "Key stored in the OS keychain." ? null : current));
      }
      return result.keysPresent;
    });
    setKeysFailed(false);
  };
  const load = async () => {
    const payload = await prefetchSettings();
    rememberSettings(payload);
    setData(payload);
  };
  useEffect(() => {
    void load().catch((err: Error) => setError(err.message));
  }, []);
  useEffect(() => {
    if (!active) return;
    void api<typeof connectors>("/v1/connectors")
      .then(setConnectors)
      .catch(() => setConnectors([]));
    void api<{ available: boolean; detail: string }>("/v1/browser")
      .then((status) => setBrowserDetail(status.available ? null : status.detail))
      .catch(() => setBrowserDetail(null));
  }, [active]);
  useEffect(() => {
    if (!active) return;
    // Paint first. Key presence is refreshed in the background on every open.
    let inner = 0;
    const outer = window.requestAnimationFrame(() => {
      inner = window.requestAnimationFrame(() => {
        void loadKeys().catch((err: unknown) => {
          setKeysFailed(true);
          setKeyError(errorMessage(err, "Couldn't check key"));
        });
      });
    });
    return () => {
      window.cancelAnimationFrame(outer);
      window.cancelAnimationFrame(inner);
    };
  }, [active]);

  if (!data) {
    return error ? (
      <p className="banner error">{error}</p>
    ) : (
      <p className="muted pad">Loading settings…</p>
    );
  }

  const saveModels = async () => {
    setError(null);
    try {
      const patch: Record<string, unknown> = {
        localOnly: data.settings.localOnly,
        taskModels: data.settings.taskModels,
      };
      if (data.settings.displayName) patch.displayName = data.settings.displayName;
      await api("/v1/settings", {
        method: "PUT",
        body: JSON.stringify(patch),
      });
      setSaved("Settings saved on this device.");
      await load();
    } catch (err) {
      setSaved(null);
      setError(err instanceof Error ? err.message : "Could not save settings");
    }
  };

  return (
    <div>
      <header className="page-head">
        <div>
          <h1>Settings</h1>
          <p>Choose providers, keep keys in the OS keychain, and see where each task sends text.</p>
        </div>
      </header>

      {browserDetail ? <p className="banner error">{browserDetail}</p> : null}

      <section className="card stack">
        <label className="toggle">
          <span>
            <strong>Local-only mode</strong>
            <em>
              Blocks Anthropic, OpenAI, and other cloud endpoints. Ollama or LM Studio stay
              available.
            </em>
          </span>
          <input
            type="checkbox"
            checked={data.settings.localOnly}
            onChange={(e) =>
              setData({
                ...data,
                settings: { ...data.settings, localOnly: e.target.checked },
              })
            }
          />
        </label>
      </section>

      <section className="card stack">
        <h2>Cloud redaction</h2>
        <p className="muted">
          Redaction is on by default for each cloud provider. It cannot guarantee removing every
          identifying detail.
        </p>
        {Object.entries(data.settings.providerRedaction).some(([, on]) => on === false) ? (
          <p className="banner error">
            Redaction is off for at least one cloud provider. Personal details can be sent to that
            provider.
          </p>
        ) : null}
        {(["anthropic", "openai", "openai-compatible"] as const).map((provider) => (
          <label key={provider} className="toggle">
            <span>
              <strong>{provider}</strong>
              <em>Redact personal details before this provider sees them.</em>
            </span>
            <input
              type="checkbox"
              checked={data.settings.providerRedaction[provider] !== false}
              onChange={(e) => {
                const enabled = e.target.checked;
                if (
                  !enabled &&
                  !window.confirm(
                    `Turn off redaction for ${provider}? Personal details may be sent to that provider.`,
                  )
                ) {
                  return;
                }
                void api("/v1/settings", {
                  method: "PUT",
                  body: JSON.stringify({ providerRedaction: { [provider]: enabled } }),
                })
                  .then(() => load())
                  .catch((err: unknown) => setError(errorMessage(err, "Could not save redaction")));
              }}
            />
          </label>
        ))}
        <label className="toggle">
          <span>
            <strong>Treat the compatible endpoint as local</strong>
            <em>
              Leave this off unless that endpoint stays on this device. Loopback is still redacted
              by default.
            </em>
          </span>
          <input
            type="checkbox"
            checked={data.settings.providers["openai-compatible"]?.local === true}
            onChange={(e) =>
              void api("/v1/settings", {
                method: "PUT",
                body: JSON.stringify({
                  providers: {
                    "openai-compatible": {
                      ...data.settings.providers["openai-compatible"],
                      local: e.target.checked,
                    },
                  },
                }),
              })
                .then(() => load())
                .catch((err: unknown) =>
                  setError(errorMessage(err, "Could not save the local mark")),
                )
            }
          />
        </label>
      </section>

      <section className="card stack">
        <h2>Per-task models</h2>
        {Object.entries(data.settings.taskModels).map(([task, choice]) => (
          <div key={task} className="model-row">
            <strong>{task}</strong>
            <select
              value={choice.provider}
              onChange={(e) =>
                setData({
                  ...data,
                  settings: {
                    ...data.settings,
                    taskModels: {
                      ...data.settings.taskModels,
                      [task]: { ...choice, provider: e.target.value },
                    },
                  },
                })
              }
            >
              <option value="mock">mock</option>
              {PROVIDERS.map((id) => (
                <option key={id} value={id}>
                  {id}
                </option>
              ))}
            </select>
            <input
              value={choice.model}
              onChange={(e) =>
                setData({
                  ...data,
                  settings: {
                    ...data.settings,
                    taskModels: {
                      ...data.settings.taskModels,
                      [task]: { ...choice, model: e.target.value },
                    },
                  },
                })
              }
            />
            <span className="muted small">
              Sends text to{" "}
              {data.settings.localOnly ? "a local model" : `${choice.provider} / ${choice.model}`}
            </span>
          </div>
        ))}
        <button className="btn primary" onClick={() => void saveModels()}>
          Save model choices
        </button>
        {saved ? <p className="muted">{saved}</p> : null}
        {error ? <p className="banner error">{error}</p> : null}
      </section>

      <section className="card stack">
        <h2>Provider keys</h2>
        <p className="muted">
          Keys are stored in the OS keychain ({data.secretsBackend}). If the keychain is
          unavailable, JobSeeker refuses to save the key. Environment variables such as
          JOBSEEKER_KEY_ANTHROPIC can still be read. Keys are never shown again and never logged.
        </p>
        {(["anthropic", "openai", "openai-compatible", "lmstudio"] as const).map((provider) => (
          <div key={provider} className="model-row keys">
            <strong>{provider}</strong>
            <input
              type="password"
              placeholder={
                keysFailed
                  ? "Couldn't check key"
                  : keysPresent == null
                    ? "Checking key…"
                    : keysPresent[provider]
                      ? "Key stored"
                      : "Paste API key"
              }
              value={keys[provider] ?? ""}
              onChange={(e) => setKeys({ ...keys, [provider]: e.target.value })}
            />
            <button
              className="btn ghost"
              onClick={() =>
                void api("/v1/settings/keys", {
                  method: "PUT",
                  body: JSON.stringify({ provider, apiKey: keys[provider] }),
                })
                  .then(() => {
                    setKeys({ ...keys, [provider]: "" });
                    setKeyError(null);
                    setSaved("Key stored in the OS keychain.");
                    return loadKeys();
                  })
                  .catch((err: Error) => {
                    setSaved(null);
                    setKeyError(err.message);
                  })
              }
            >
              Store key
            </button>
            <button
              className="btn ghost"
              onClick={() =>
                void api("/v1/settings/keys", {
                  method: "DELETE",
                  body: JSON.stringify({ provider }),
                })
                  .then(() => {
                    setKeys({ ...keys, [provider]: "" });
                    setKeyError(null);
                    setSaved("Key removed from the OS keychain.");
                    return loadKeys();
                  })
                  .catch((err: unknown) => {
                    setSaved(null);
                    setKeyError(errorMessage(err, "Could not remove key"));
                  })
              }
            >
              Remove key
            </button>
          </div>
        ))}
        {keyError ? <p className="banner error">{keyError}</p> : null}
      </section>

      <section className="card stack">
        <h2>Local model endpoints</h2>
        <p className="muted">Local-only mode accepts loopback URLs only.</p>
        {(["ollama", "lmstudio", "openai-compatible"] as const).map((provider) => (
          <label key={provider} className="model-row keys">
            <strong>{provider}</strong>
            <input
              value={data.settings.providers[provider]?.baseUrl ?? ""}
              onChange={(e) =>
                setData({
                  ...data,
                  settings: {
                    ...data.settings,
                    providers: {
                      ...data.settings.providers,
                      [provider]: {
                        ...data.settings.providers[provider],
                        enabled: data.settings.providers[provider]?.enabled ?? false,
                        baseUrl: e.target.value,
                      },
                    },
                  },
                })
              }
            />
          </label>
        ))}
        <button
          className="btn ghost"
          onClick={() =>
            void api("/v1/settings", {
              method: "PUT",
              body: JSON.stringify({ providers: data.settings.providers }),
            })
              .then(() => {
                setError(null);
                setSaved("Endpoint URLs saved.");
              })
              .catch((err: Error) => {
                setSaved(null);
                setError(err.message);
              })
          }
        >
          Save endpoints
        </button>
      </section>

      <section className="card stack">
        <h2>Import</h2>
        <label className="field">
          v0.7 data folder
          <span className="field-row">
            <input
              value={importPath}
              onChange={(e) => setImportPath(e.target.value)}
              placeholder="Folder with your v0.7 data"
            />
            {desktopPicker ? (
              <button
                className="btn ghost"
                type="button"
                onClick={() =>
                  void import("../lib/folder")
                    .then(({ pickFolder }) => pickFolder())
                    .then((selected) => {
                      if (selected) setImportPath(selected);
                      setImportError(null);
                    })
                    .catch((err: unknown) =>
                      setImportError(errorMessage(err, "Folder picker failed")),
                    )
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
            void api("/v1/import/v07", {
              method: "POST",
              body: JSON.stringify({ path: importPath }),
            })
              .then(() => onImported?.())
              .then(() => {
                setImportError(null);
                setSaved("Imported v0.7 data.");
              })
              .catch((err: Error) => {
                setSaved(null);
                setImportError(err.message);
              })
          }
        >
          Import v0.7 folder
        </button>
        {importError ? <p className="banner error">{importError}</p> : null}
      </section>

      <section className="card stack">
        <h2>Connectors</h2>
        <p className="muted">
          Gmail and Calendar use read-only scopes. JobSeeker never sends mail or edits events.
          Sweeps use a dedicated browser profile you sign in to yourself.
        </p>
        <label className="field">
          Google OAuth client id
          <input value={clientId} onChange={(event) => setClientId(event.target.value)} />
        </label>
        <button
          className="btn ghost"
          onClick={() =>
            void api("/v1/settings", {
              method: "PUT",
              body: JSON.stringify({ googleClientId: clientId }),
            }).then(() => setSaved("Google client id saved."))
          }
        >
          Save client id
        </button>
        {connectors.map((connector) => (
          <article key={connector.id} className="card">
            <h3>{connector.label}</h3>
            <p>{connector.connected ? "Connected" : "Not connected"}</p>
            <p className="muted">{(connector.scopes ?? []).join(", ") || connector.detail}</p>
            <p className="muted">Last sync: {connector.lastSync || "Never"}</p>
            {connector.id === "gmail" || connector.id === "calendar" ? (
              <div className="field-row">
                {connector.connected ? (
                  <button
                    className="btn ghost"
                    onClick={() =>
                      void api(`/v1/connectors/${connector.id}/disconnect`, {
                        method: "POST",
                      }).then(() => api<typeof connectors>("/v1/connectors").then(setConnectors))
                    }
                  >
                    Disconnect
                  </button>
                ) : (
                  <button
                    className="btn ghost"
                    onClick={() =>
                      void api<{ authUrl: string }>(`/v1/connectors/${connector.id}/connect`, {
                        method: "POST",
                      })
                        .then((started) => {
                          window.open(started.authUrl, "_blank", "noopener");
                          setSaved(
                            `Finish ${connector.label} sign-in in the browser. Access stays read-only.`,
                          );
                        })
                        .catch((err: unknown) =>
                          setError(errorMessage(err, "Could not start Google sign-in")),
                        )
                    }
                  >
                    Connect
                  </button>
                )}
              </div>
            ) : null}
          </article>
        ))}
        <p className="muted">
          Data stays on this device except calls to the AI provider you choose, and those are
          redacted.
        </p>
        <div className="model-row">
          <input
            placeholder="Company"
            value={manual.company}
            onChange={(e) => setManual({ ...manual, company: e.target.value })}
          />
          <input
            placeholder="Role title"
            value={manual.title}
            onChange={(e) => setManual({ ...manual, title: e.target.value })}
          />
          <input
            placeholder="https:// job URL"
            value={manual.jobUrl}
            onChange={(e) => setManual({ ...manual, jobUrl: e.target.value })}
          />
          <button
            className="btn ghost"
            onClick={() =>
              void api("/v1/manual/role", {
                method: "POST",
                body: JSON.stringify({
                  company: manual.company,
                  title: manual.title,
                  jobUrl: manual.jobUrl || undefined,
                }),
              })
                .then(() => setSaved("Role added."))
                .catch((err: Error) => setSaved(err.message))
            }
          >
            Add role
          </button>
        </div>
      </section>
    </div>
  );
}
