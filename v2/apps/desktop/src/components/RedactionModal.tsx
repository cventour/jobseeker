import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { bindRedactionModal, type RedactionPreview } from "../lib/redaction";

const COUNT_LABEL: Record<string, string> = {
  NAME: "names",
  EMAIL: "emails",
  PHONE: "phones",
  ADDR: "addresses",
  ID: "ids",
  URL: "profile links",
  DOB: "dates of birth",
};

export function RedactionHost() {
  const [preview, setPreview] = useState<RedactionPreview | null>(null);
  const [remember, setRemember] = useState(false);
  const [resolveAsk, setResolveAsk] = useState<((accepted: boolean) => void) | null>(null);

  useEffect(() => {
    bindRedactionModal(
      (next) =>
        new Promise<boolean>((resolve) => {
          setRemember(false);
          setPreview(next);
          setResolveAsk(() => resolve);
        }),
    );
    return () => bindRedactionModal(null);
  }, []);

  if (!preview) return null;

  const finish = async (accepted: boolean) => {
    if (accepted) {
      await api("/v1/redaction/ack", {
        method: "POST",
        body: JSON.stringify({ provider: preview.provider, remember }),
      });
    }
    resolveAsk?.(accepted);
    setPreview(null);
    setResolveAsk(null);
  };

  const counts = Object.entries(preview.counts)
    .filter(([, count]) => count > 0)
    .map(([kind, count]) => `${count} ${COUNT_LABEL[kind] ?? kind.toLowerCase()}`);

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="redaction-title"
    >
      <div className="modal card">
        <h2 id="redaction-title">Review what will be sent</h2>
        <p className="muted">{preview.notice}</p>
        <p>{counts.length ? counts.join(", ") : "No personal details were found in this text."}</p>
        <div className="compare">
          <section>
            <h3>On this device</h3>
            <pre>{preview.original}</pre>
          </section>
          <section>
            <h3>Sent to {preview.provider}</h3>
            <pre>{preview.display}</pre>
          </section>
        </div>
        <label className="field-row">
          <input
            type="checkbox"
            checked={remember}
            onChange={(event) => setRemember(event.target.checked)}
          />
          <span>
            Don&apos;t ask again for {preview.provider}. Leave this unticked to review the next call
            too.
          </span>
        </label>
        <div className="field-row">
          <button className="btn ghost" type="button" onClick={() => void finish(false)}>
            Cancel
          </button>
          <button className="btn primary" type="button" onClick={() => void finish(true)}>
            Send this redacted text
          </button>
        </div>
      </div>
    </div>
  );
}
