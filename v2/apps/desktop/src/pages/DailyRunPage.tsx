import { useEffect, useState } from "react";
import { api } from "../lib/api";

interface Step {
  id: string;
  status: string;
  durationMs: number;
  error: string | null;
}

export function DailyRunPage() {
  const [steps, setSteps] = useState<Step[]>([]);
  const load = async () => {
    const receipt = await api<{ steps: Step[] }>("/v1/run");
    setSteps(receipt.steps ?? []);
  };
  useEffect(() => {
    void load();
  }, []);
  return (
    <div>
      <header className="page-head">
        <div>
          <h1>Daily run</h1>
          <p>Sync, sweep, fit, brief, and drafts. Nothing is sent or submitted.</p>
        </div>
        <button
          className="btn primary"
          onClick={() => void api("/v1/run", { method: "POST" }).then(() => load())}
        >
          Run now
        </button>
      </header>
      <section className="card">
        {steps.length === 0 ? <p className="muted">No daily run yet.</p> : null}
        <ul>
          {steps.map((step) => (
            <li key={step.id}>
              <div>
                {step.id}: {step.status} ({step.durationMs} ms)
                {step.error ? ` — ${step.error}` : ""}
              </div>
              {step.status === "failed" ? (
                <button
                  className="btn ghost"
                  onClick={() =>
                    void api("/v1/run/retry", {
                      method: "POST",
                      body: JSON.stringify({ step: step.id }),
                    }).then(() => load())
                  }
                >
                  Retry step
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
