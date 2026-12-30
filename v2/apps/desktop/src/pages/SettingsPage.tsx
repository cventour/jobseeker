import { useEffect, useState } from "react";
import { api } from "../lib/api";

interface SettingsPayload {
  settings: {
    localOnly: boolean;
    displayName: string;
    taskModels: Record<string, { provider: string; model: string; tier: string }>;
    providers: Record<string, { enabled: boolean; baseUrl?: string }>;
  };
  keysPresent: Record<string, boolean>;
}

const PROVIDERS = ["anthropic", "openai", "openai-compatible", "ollama", "lmstudio"] as const;

export function SettingsPage() {
  const [data, setData] = useState<SettingsPayload | null>(null);
  const [keys, setKeys] = useState<Record<string, string>>({});
  const [saved, setSaved] = useState<string | null>(null);

  const load = async () => setData(await api<SettingsPayload>("/v1/settings"));
  useEffect(() => {
    void load();
  }, []);

  if (!data) return <p className="muted pad">Loading settings…</p>;

  const saveModels = async () => {
    await api("/v1/settings", {
      method: "PUT",
      body: JSON.stringify({
        localOnly: data.settings.localOnly,
        taskModels: data.settings.taskModels,
        displayName: data.settings.displayName,
      }),
    });
    setSaved("Settings saved on this device.");
    await load();
  };

  return (
    <div>
      <header className="page-head">
        <div>
          <h1>Settings</h1>
          <p>Choose providers, keep keys in the OS keychain, and see where each task sends text.</p>
        </div>
      </header>

      <section className="card stack">
        <label className="toggle">
          <span>
            <strong>Local-only mode</strong>
            <em>Blocks Anthropic, OpenAI, and other cloud endpoints. Ollama or LM Studio stay available.</em>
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
              Sends text to {data.settings.localOnly ? "a local model" : `${choice.provider} / ${choice.model}`}
            </span>
          </div>
        ))}
        <button className="btn primary" onClick={() => void saveModels()}>
          Save model choices
        </button>
        {saved ? <p className="muted">{saved}</p> : null}
      </section>

      <section className="card stack">
        <h2>Provider keys</h2>
        <p className="muted">Keys are written to the OS keychain. They are never shown again and never logged.</p>
        {(["anthropic", "openai", "openai-compatible", "lmstudio"] as const).map((provider) => (
          <div key={provider} className="model-row keys">
            <strong>{provider}</strong>
            <input
              type="password"
              placeholder={data.keysPresent[provider] ? "Key stored" : "Paste API key"}
              value={keys[provider] ?? ""}
              onChange={(e) => setKeys({ ...keys, [provider]: e.target.value })}
            />
            <button
              className="btn ghost"
              onClick={() =>
                void api("/v1/settings/keys", {
                  method: "PUT",
                  body: JSON.stringify({ provider, apiKey: keys[provider] }),
                }).then(() => {
                  setKeys({ ...keys, [provider]: "" });
                  return load();
                })
              }
            >
              Store key
            </button>
          </div>
        ))}
      </section>
    </div>
  );
}
