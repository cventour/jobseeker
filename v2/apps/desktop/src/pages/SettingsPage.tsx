import { useEffect, useState } from "react";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { api } from "../lib/api";
import { errorMessage } from "../lib/errors";
import {
  cachedSettings,
  prefetchSettings,
  rememberSettings,
  type SettingsPayload,
} from "../lib/settings-cache";

const PROVIDERS = ["anthropic", "openai", "openai-compatible", "ollama", "lmstudio"] as const;

function defaultModel(provider: string, tier: string): string {
  if (provider === "anthropic") return "claude-sonnet-4";
  if (provider === "openai") return "gpt-4.1";
  if (provider === "openai-compatible") return "openai/gpt-4.1";
  return tier === "fast" ? "llama3.2" : "llama3.1";
}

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
  const [clientSecret, setClientSecret] = useState("");
  const [secretStored, setSecretStored] = useState(false);
  const [section, setSection] = useState<
    "profile" | "models" | "keys" | "connectors" | "redaction" | "import"
  >("models");
  const [profileInfo, setProfileInfo] = useState<{
    profilePath: string;
    lastSweep: { at?: string; stored?: number } | null;
  } | null>(null);
  const [careerDraft, setCareerDraft] = useState("");
  const [linkedinDraft, setLinkedinDraft] = useState("");
  const [connectorError, setConnectorError] = useState<{ id: string; text: string } | null>(null);
  const [clientIdError, setClientIdError] = useState<string | null>(null);
  const [secretError, setSecretError] = useState<string | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [sweepError, setSweepError] = useState<string | null>(null);
  const [channelError, setChannelError] = useState<string | null>(null);
  const [whatsappExportDir, setWhatsappExportDir] = useState("");
  const [whatsappChoices, setWhatsappChoices] = useState<string[]>([]);
  const [whatsappSelected, setWhatsappSelected] = useState<string[]>([]);
  const [pendingRedactionOff, setPendingRedactionOff] = useState<string | null>(null);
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
    setClientId(payload.settings.googleClientId ?? "");
    setWhatsappExportDir(payload.settings.whatsappExportDir ?? "");
    setWhatsappSelected(payload.settings.whatsappChats ?? []);
  };
  useEffect(() => {
    void load().catch((err: unknown) => setError(errorMessage(err, "Could not load settings")));
  }, []);
  useEffect(() => {
    if (!active || section !== "connectors") return;
    void api<typeof connectors>("/v1/connectors")
      .then(setConnectors)
      .catch(() => setConnectors([]));
    void api<{
      available: boolean;
      detail: string;
      profilePath: string;
      lastSweep: { at?: string; stored?: number } | null;
    }>("/v1/browser")
      .then((status) => {
        setBrowserDetail(status.available ? null : status.detail);
        setProfileInfo({ profilePath: status.profilePath, lastSweep: status.lastSweep });
      })
      .catch(() => setBrowserDetail(null));
    void api<{ stored: boolean }>("/v1/settings/google-secret")
      .then((status) => setSecretStored(status.stored))
      .catch(() => setSecretStored(false));
  }, [active, section]);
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
      setError(errorMessage(err, "Could not save settings"));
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
      <nav className="subnav">
        {(
          [
            ["profile", "Profile"],
            ["models", "Models & providers"],
            ["keys", "Provider keys"],
            ["connectors", "Connectors"],
            ["redaction", "Redaction & privacy"],
            ["import", "Import/Export"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            className={section === id ? "btn primary" : "btn ghost"}
            onClick={() => setSection(id)}
          >
            {label}
          </button>
        ))}
      </nav>

      {section === "profile" ? (
        <section className="card stack">
          <h2>Profile</h2>
          <p>Name: {data.settings.displayName || "Not set"}</p>
          <p className="muted">
            Data stays on this device except calls to the AI provider you choose, which are redacted
            unless you turn redaction off for that provider.
          </p>
        </section>
      ) : null}

      <section className="card stack" hidden={section !== "models"}>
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

      <section className="card stack" hidden={section !== "redaction"}>
        <h2>Cloud redaction</h2>
        <p className="muted">
          Data stays on this device except calls to the AI provider you choose, which are redacted
          unless you turn redaction off for that provider.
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
                if (!enabled) {
                  setPendingRedactionOff(provider);
                  return;
                }
                void api("/v1/settings", {
                  method: "PUT",
                  body: JSON.stringify({ providerRedaction: { [provider]: true } }),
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

      <section className="card stack" hidden={section !== "models"}>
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
                      [task]: {
                        ...choice,
                        provider: e.target.value,
                        model: defaultModel(e.target.value, choice.tier),
                      },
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

      <section className="card stack" hidden={section !== "keys"}>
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
                  .catch((err: unknown) => {
                    setSaved(null);
                    setKeyError(errorMessage(err, "Could not store the key"));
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

      <section className="card stack" hidden={section !== "models"}>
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

      <section className="card stack" hidden={section !== "import"}>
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
              .catch((err: unknown) => {
                setSaved(null);
                setImportError(errorMessage(err, "Could not import that folder"));
              })
          }
        >
          Import v0.7 folder
        </button>
        {importError ? <p className="banner error">{importError}</p> : null}
      </section>

      {section === "connectors" ? (
        <section className="card stack">
          <h2>Connectors</h2>
          <p className="muted">
            Gmail and Calendar are read from the JobSeeker browser after you sign in to Google
            there. JobSeeker never sends mail or edits events.
          </p>
          <button
            className="btn ghost"
            onClick={() =>
              void api("/v1/browser/google", { method: "POST" })
                .then(() => {
                  setConnectorError(null);
                  setSaved("Sign in to Google in the JobSeeker browser, then close that window.");
                })
                .catch((err: unknown) =>
                  setConnectorError({
                    id: "gmail",
                    text: errorMessage(err, "Could not open the JobSeeker browser"),
                  }),
                )
            }
          >
            Sign in to Google in the JobSeeker browser
          </button>
          <details>
            <summary>Advanced: use Google API</summary>
            <p>Saved client id: {data.settings.googleClientId || "Not set"}</p>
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
                })
                  .then(() => {
                    setClientIdError(null);
                    setSaved("Google client id saved.");
                    return load();
                  })
                  .catch((err: unknown) => {
                    setSaved(null);
                    setClientIdError(errorMessage(err, "Could not save the client id"));
                  })
              }
            >
              Save client id
            </button>
            {clientIdError ? <p className="banner error">{clientIdError}</p> : null}
            <label className="field">
              Google client secret
              <input
                type="password"
                value={clientSecret}
                onChange={(event) => setClientSecret(event.target.value)}
                placeholder={secretStored ? "Stored" : "Optional"}
              />
            </label>
            <p className="muted">
              {secretStored
                ? "Client secret stored in the OS keychain."
                : "No client secret stored."}
            </p>
            <div className="field-row">
              <button
                className="btn ghost"
                onClick={() =>
                  void api("/v1/settings/google-secret", {
                    method: "PUT",
                    body: JSON.stringify({ clientSecret }),
                  })
                    .then(() => {
                      setClientSecret("");
                      setSecretStored(true);
                      setSecretError(null);
                      setSaved("Google client secret stored.");
                    })
                    .catch((err: unknown) =>
                      setSecretError(errorMessage(err, "Could not store the client secret")),
                    )
                }
              >
                Store secret
              </button>
            </div>
            {secretError ? <p className="banner error">{secretError}</p> : null}
            <div className="field-row">
              {secretStored ? (
                <button
                  className="btn ghost"
                  onClick={() =>
                    void api("/v1/settings/google-secret", { method: "DELETE" }).then(() => {
                      setSecretStored(false);
                      setSaved("Google client secret removed.");
                    })
                  }
                >
                  Remove
                </button>
              ) : null}
            </div>
            <div className="field-row">
              <button
                className="btn ghost"
                onClick={() =>
                  void api<{ authUrl: string }>("/v1/connectors/gmail/connect", { method: "POST" })
                    .then((started) => {
                      window.open(started.authUrl, "_blank", "noopener");
                      setSaved("Finish Gmail sign-in in the browser. Access stays read-only.");
                    })
                    .catch((err: unknown) =>
                      setConnectorError({
                        id: "gmail",
                        text: errorMessage(err, "Could not start Google sign-in"),
                      }),
                    )
                }
              >
                Connect Gmail with Google API
              </button>
              <button
                className="btn ghost"
                onClick={() =>
                  void api<{ authUrl: string }>("/v1/connectors/calendar/connect", {
                    method: "POST",
                  })
                    .then((started) => {
                      window.open(started.authUrl, "_blank", "noopener");
                      setSaved("Finish Calendar sign-in in the browser. Access stays read-only.");
                    })
                    .catch((err: unknown) =>
                      setConnectorError({
                        id: "calendar",
                        text: errorMessage(err, "Could not start Google sign-in"),
                      }),
                    )
                }
              >
                Connect Calendar with Google API
              </button>
            </div>
          </details>
          {connectors
            .filter((connector) => connector.id === "gmail" || connector.id === "calendar")
            .map((connector) => (
              <article key={connector.id} className="card">
                <h3>{connector.label}</h3>
                <p>{connector.connected ? "Google API connected" : "Browser profile"}</p>
                <p className="muted">{connector.detail}</p>
                <p className="muted">Last sync: {connector.lastSync || "Never"}</p>
                {connectorError?.id === connector.id ? (
                  <p className="banner error">{connectorError.text}</p>
                ) : null}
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
                        void api(`/v1/connectors/${connector.id}/sync`, { method: "POST" })
                          .then(() => api<typeof connectors>("/v1/connectors").then(setConnectors))
                          .catch((err: unknown) =>
                            setConnectorError({
                              id: connector.id,
                              text: errorMessage(err, "Could not read Google"),
                            }),
                          )
                      }
                    >
                      Read now
                    </button>
                  )}
                </div>
              </article>
            ))}
          <h3>Browser profile</h3>
          <p>Profile path: {profileInfo?.profilePath ?? "Not created yet"}</p>
          <p>
            Last sweep:{" "}
            {profileInfo?.lastSweep?.at
              ? `${profileInfo.lastSweep.at} · ${profileInfo.lastSweep.stored ?? 0} roles stored`
              : "Never"}
          </p>
          <p className="muted">LinkedIn sign-in is checked when a sweep opens the profile.</p>
          <button
            className="btn ghost"
            onClick={() =>
              void api("/v1/browser/open", { method: "POST" })
                .then(() => {
                  setProfileError(null);
                  setSaved("Sign in to job boards in the browser window, then close it.");
                })
                .catch((err: unknown) =>
                  setProfileError(errorMessage(err, "Could not open the browser profile")),
                )
            }
          >
            Open profile
          </button>
          {profileError ? <p className="banner error">{profileError}</p> : null}
          <h3>Sweep targets</h3>
          <ul>
            {(data.settings.linkedinUrls ?? []).map((url) => (
              <li key={url}>
                {url}{" "}
                <button
                  className="btn ghost"
                  onClick={() =>
                    void api("/v1/settings", {
                      method: "PUT",
                      body: JSON.stringify({
                        linkedinUrls: (data.settings.linkedinUrls ?? []).filter(
                          (item) => item !== url,
                        ),
                      }),
                    }).then(() => load())
                  }
                >
                  Remove
                </button>
              </li>
            ))}
            {(data.settings.careersUrls ?? []).map((url) => (
              <li key={url}>
                {url}{" "}
                <button
                  className="btn ghost"
                  onClick={() =>
                    void api("/v1/settings", {
                      method: "PUT",
                      body: JSON.stringify({
                        careersUrls: (data.settings.careersUrls ?? []).filter(
                          (item) => item !== url,
                        ),
                      }),
                    }).then(() => load())
                  }
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
          <label className="field">
            LinkedIn Jobs search URL
            <input
              value={linkedinDraft}
              onChange={(event) => setLinkedinDraft(event.target.value)}
            />
          </label>
          <label className="field">
            Careers URL
            <input value={careerDraft} onChange={(event) => setCareerDraft(event.target.value)} />
          </label>
          <button
            className="btn ghost"
            onClick={() =>
              void api("/v1/settings", {
                method: "PUT",
                body: JSON.stringify({
                  linkedinUrls: linkedinDraft
                    ? [...(data.settings.linkedinUrls ?? []), linkedinDraft]
                    : data.settings.linkedinUrls,
                  careersUrls: careerDraft
                    ? [...(data.settings.careersUrls ?? []), careerDraft]
                    : data.settings.careersUrls,
                }),
              })
                .then(() => {
                  setLinkedinDraft("");
                  setCareerDraft("");
                  setSweepError(null);
                  return load();
                })
                .catch((err: unknown) =>
                  setSweepError(errorMessage(err, "Sweep target must be a public https URL")),
                )
            }
          >
            Add sweep target
          </button>
          {sweepError ? <p className="banner error">{sweepError}</p> : null}
          <h3>LinkedIn messages</h3>
          <p className="muted">
            Reads inbox previews only. JobSeeker does not open a thread, reply, or mark messages
            read where that can be avoided.
          </p>
          {connectors.find((item) => item.id === "linkedin")?.detail ? (
            <p>{connectors.find((item) => item.id === "linkedin")?.detail}</p>
          ) : null}
          <button
            className="btn ghost"
            onClick={() =>
              void api<{ detail: string }>("/v1/channels/linkedin/check", { method: "POST" })
                .then((result) => {
                  setChannelError(null);
                  setSaved(result.detail);
                  return api<typeof connectors>("/v1/connectors").then(setConnectors);
                })
                .catch((err: unknown) =>
                  setChannelError(errorMessage(err, "Could not check LinkedIn messages")),
                )
            }
          >
            Check LinkedIn messages
          </button>
          <h3>WhatsApp digest</h3>
          <p className="muted">
            Off by default. JobSeeker reads only the chats you select, from WhatsApp Web or an
            export folder. It never sends a message.
          </p>
          {data?.settings.whatsappDigestEnabled ? (
            <>
              <p>
                Digest is on for {(data.settings.whatsappChats ?? []).join(", ") || "no chats"}.
              </p>
              {connectors.find((item) => item.id === "whatsapp")?.detail ? (
                <p>{connectors.find((item) => item.id === "whatsapp")?.detail}</p>
              ) : null}
            </>
          ) : (
            <p>
              {connectors.find((item) => item.id === "whatsapp")?.detail ||
                "WhatsApp digest is off."}
            </p>
          )}
          <label className="field">
            WhatsApp export folder
            <input
              value={whatsappExportDir}
              onChange={(event) => setWhatsappExportDir(event.target.value)}
              placeholder="Optional folder of WhatsApp chat exports"
            />
          </label>
          <button
            className="btn ghost"
            onClick={() =>
              void api("/v1/settings", {
                method: "PUT",
                body: JSON.stringify({ whatsappExportDir }),
              })
                .then(() =>
                  api<{ chats: string[]; detail: string }>("/v1/channels/whatsapp/preview", {
                    method: "POST",
                  }),
                )
                .then((preview) => {
                  setWhatsappChoices(preview.chats);
                  setChannelError(null);
                  setSaved(preview.detail);
                })
                .catch((err: unknown) =>
                  setChannelError(errorMessage(err, "Could not list WhatsApp chats")),
                )
            }
          >
            List chats for consent
          </button>
          {whatsappChoices.length ? (
            <fieldset className="stack">
              <legend>Chats JobSeeker may read</legend>
              {whatsappChoices.map((chat) => (
                <label key={chat} className="consent-row">
                  <input
                    type="checkbox"
                    checked={whatsappSelected.includes(chat)}
                    onChange={(event) =>
                      setWhatsappSelected((current) =>
                        event.target.checked
                          ? [...current, chat]
                          : current.filter((item) => item !== chat),
                      )
                    }
                  />
                  <span>{chat}</span>
                </label>
              ))}
              <button
                className="btn primary"
                onClick={() =>
                  void api("/v1/channels/whatsapp/consent", {
                    method: "POST",
                    body: JSON.stringify({ chats: whatsappSelected, exportDir: whatsappExportDir }),
                  })
                    .then(() => {
                      setChannelError(null);
                      setSaved("WhatsApp consent saved. Only the selected chats will be read.");
                      return load();
                    })
                    .catch((err: unknown) =>
                      setChannelError(errorMessage(err, "Could not save WhatsApp consent")),
                    )
                }
              >
                Confirm consent for selected chats
              </button>
            </fieldset>
          ) : null}
          {data?.settings.whatsappDigestEnabled ? (
            <button
              className="btn ghost"
              onClick={() =>
                void api("/v1/channels/whatsapp/disable", { method: "POST" })
                  .then(() => {
                    setWhatsappSelected([]);
                    setChannelError(null);
                    setSaved("WhatsApp digest turned off and consent cleared.");
                    return load();
                  })
                  .catch((err: unknown) =>
                    setChannelError(errorMessage(err, "Could not turn off the WhatsApp digest")),
                  )
              }
            >
              Turn off WhatsApp digest
            </button>
          ) : null}
          <button
            className="btn ghost"
            onClick={() =>
              void api<{ detail: string }>("/v1/channels/whatsapp/check", { method: "POST" })
                .then((result) => {
                  setChannelError(null);
                  setSaved(result.detail);
                  return api<typeof connectors>("/v1/connectors").then(setConnectors);
                })
                .catch((err: unknown) =>
                  setChannelError(errorMessage(err, "Could not check WhatsApp")),
                )
            }
          >
            Check WhatsApp digest
          </button>
          {channelError ? <p className="banner error">{channelError}</p> : null}
          <p className="muted">
            Data stays on this device except calls to the AI provider you choose, which are redacted
            unless you turn redaction off for that provider.
          </p>
        </section>
      ) : null}
      {pendingRedactionOff ? (
        <ConfirmDialog
          title={`Turn off redaction for ${pendingRedactionOff}?`}
          body="Personal details may be sent to that provider."
          confirmLabel="Turn off redaction"
          onCancel={() => setPendingRedactionOff(null)}
          onConfirm={() => {
            const provider = pendingRedactionOff;
            setPendingRedactionOff(null);
            void api("/v1/settings", {
              method: "PUT",
              body: JSON.stringify({ providerRedaction: { [provider]: false } }),
            })
              .then(() => load())
              .catch((err: unknown) => setError(errorMessage(err, "Could not save redaction")));
          }}
        />
      ) : null}
    </div>
  );
}
