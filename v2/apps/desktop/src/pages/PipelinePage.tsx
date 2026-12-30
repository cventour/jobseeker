import { useEffect, useState } from "react";
import { api } from "../lib/api";

interface Application {
  id: string;
  company_name: string;
  role_title: string;
  kind: string;
  status: string | null;
  next_action: string | null;
  location: string | null;
}

export function PipelinePage() {
  const [rows, setRows] = useState<Application[]>([]);
  useEffect(() => {
    void api<Application[]>("/v1/pipeline").then(setRows);
  }, []);
  return (
    <div>
      <header className="page-head">
        <div>
          <h1>Pipeline</h1>
          <p>Applications and leads remembered on this device.</p>
        </div>
      </header>
      <div className="stack">
        {rows.map((row) => (
          <article key={row.id} className="card">
            <h3>
              {row.role_title} — {row.company_name}
            </h3>
            <p>
              {row.kind} · {row.status} · {row.location}
            </p>
            <p className="muted">{row.next_action}</p>
          </article>
        ))}
      </div>
    </div>
  );
}
