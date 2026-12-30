import { useEffect, useState } from "react";
import { api } from "../lib/api";

interface Contact {
  id: string;
  name: string | null;
  company: string | null;
  role: string | null;
  email: string | null;
}

export function PeoplePage() {
  const [rows, setRows] = useState<Contact[]>([]);
  useEffect(() => {
    void api<Contact[]>("/v1/people").then(setRows);
  }, []);
  return (
    <div>
      <header className="page-head">
        <div>
          <h1>People</h1>
          <p>Contacts kept locally. Names stay as recorded; nothing is guessed from an address.</p>
        </div>
      </header>
      <div className="stack">
        {rows.map((row) => (
          <article key={row.id} className="card">
            <h3>{row.name ?? row.email}</h3>
            <p>
              {row.role} · {row.company}
            </p>
            <p className="muted">{row.email}</p>
          </article>
        ))}
      </div>
    </div>
  );
}
