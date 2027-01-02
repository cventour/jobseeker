import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { dailyRunSummary, type DailyRunStepSummary } from "../lib/daily-run-summary";
import { ensureRedactionAck } from "../lib/redaction";

interface Step extends DailyRunStepSummary {
  durationMs: number;
}

interface RunPayload {
  steps: Step[];
  sent: number;
  startedAt: string | null;
  finishedAt: string | null;
  status: string;
  history: Array<{ id: string; startedAt: string; finishedAt: string | null; status: string }>;
}

function summary(step: Step): string {
  return dailyRunSummary(step);
}

function statusLabel(status: string): string {
  return status === "needs-review" ? "Needs your review" : status;
}

export function DailyRunPage() {
  const [run, setRun] = useState<RunPayload | null>(null);
  const [busy, setBusy] = useState(false);
  const load = async () => setRun(await api<RunPayload>("/v1/run"));
  useEffect(() => {
    void load();
  }, []);

  const start = async () => {
    setBusy(true);
    try {
      await api("/v1/run", { method: "POST" });
      await load();
    } finally {
      setBusy(false);
    }
  };

  const review = async (stepId: string) => {
    const task = stepId === "brief" ? "morningBrief" : stepId === "drafts" ? "draft" : "cvFit";
    await ensureRedactionAck({ task });
    await api("/v1/run/continue", { method: "POST" });
    await load();
  };

  const steps = run?.steps ?? [];
  const done = steps.filter((step) => step.status === "ok" || step.status === "skipped").length;
  const sweepErrors = steps.find((step) => step.id === "sweep")?.result?.errors ?? [];

  return (
    <div>
      <header className="page-head">
        <div>
          <h1>Daily run</h1>
          <p>
            Sync, sweep, LinkedIn messages, WhatsApp, fit, brief, and drafts. Nothing is sent or
            submitted.
          </p>
        </div>
        <button className="btn primary" disabled={busy} onClick={() => void start()}>
          {busy ? "Running…" : "Run now"}
        </button>
      </header>
      <section className="card stack">
        <p>
          Status: {run?.status ?? "idle"}
          {run?.startedAt ? ` · Started ${new Date(run.startedAt).toLocaleString()}` : ""}
        </p>
        <div className="progress" aria-label="Run progress">
          <span style={{ width: `${steps.length ? (done / steps.length) * 100 : 0}%` }} />
        </div>
        {steps.length === 0 ? (
          <p className="muted">
            {run?.history?.length ? "This run has no step receipt." : "No daily run yet."}
          </p>
        ) : null}
        <ul className="run-steps">
          {steps.map((step) => (
            <li key={step.id}>
              <div>
                <strong>{step.id}</strong>: {statusLabel(step.status)} ({step.durationMs} ms)
                <p className="muted">{summary(step)}</p>
              </div>
              {step.status === "needs-review" ? (
                <button className="btn primary" onClick={() => void review(step.id)}>
                  Review redaction
                </button>
              ) : null}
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
      {sweepErrors.length ? (
        <section className="card">
          <h2>Sweep errors</h2>
          <ul>
            {sweepErrors.map((item) => (
              <li key={item.url}>
                {item.url}: {item.error}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {steps.length ? (
        <section className="card">
          <h2>Run receipt</h2>
          <ul>
            {steps.map((step) => (
              <li key={step.id}>
                {step.id}: {summary(step)}
              </li>
            ))}
          </ul>
          <p>{run?.sent ?? 0} sent. Drafts wait in Approvals.</p>
        </section>
      ) : null}
      <section className="card">
        <h2>Run history</h2>
        {(run?.history ?? []).length === 0 ? <p className="muted">No runs yet.</p> : null}
        <ul>
          {(run?.history ?? []).map((item) => (
            <li key={item.id}>
              {new Date(item.startedAt).toLocaleString()} · {statusLabel(item.status)}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
