import { useEffect, useState } from "react";
import { api } from "../lib/api";

interface Person {
  id: string;
  name: string | null;
  company: string | null;
  role: string | null;
  email: string | null;
  lastTouch: string | null;
  nextStep: string | null;
}

export function PeoplePage() {
  const [rows, setRows] = useState<Person[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [lastMerge, setLastMerge] = useState<string | null>(null);
  const load = async () => setRows(await api<Person[]>("/v1/people"));
  useEffect(() => {
    void load();
  }, []);

  const mergeExact = async (person: Person) => {
    const other = rows.find(
      (row) =>
        row.id !== person.id &&
        row.email &&
        person.email &&
        row.email.toLowerCase() === person.email.toLowerCase(),
    );
    if (!other) {
      setMessage("No other contact has this exact email address.");
      return;
    }
    const result = await api<{ mergeId: string }>("/v1/people/merge", {
      method: "POST",
      body: JSON.stringify({ leftId: person.id, rightId: other.id }),
    });
    setLastMerge(result.mergeId);
    setMessage("Merged contacts with the same email. Names were not guessed.");
    await load();
  };

  return (
    <div>
      <header className="page-head">
        <div>
          <h1>People</h1>
          <p>Contacts merge only on an exact email match. Names stay as recorded.</p>
        </div>
      </header>
      {message ? <p className="banner">{message}</p> : null}
      {lastMerge ? (
        <button
          className="btn ghost"
          onClick={() =>
            void api(`/v1/people/merge/${lastMerge}/undo`, { method: "POST" }).then(() => {
              setLastMerge(null);
              setMessage("Merge undone.");
              return load();
            })
          }
        >
          Undo merge
        </button>
      ) : null}
      <div className="stack">
        {rows.map((row) => (
          <article key={row.id} className="card">
            <h3>{row.name ?? row.email ?? "Unnamed contact"}</h3>
            <p>
              {row.role} · {row.company}
            </p>
            <p className="muted">{row.email ?? "No email recorded"}</p>
            <p>Last touch: {row.lastTouch ?? "None recorded"}</p>
            <p>Next step: {row.nextStep ?? "None recorded"}</p>
            {rows.some(
              (other) =>
                other.id !== row.id &&
                other.email &&
                row.email &&
                other.email.toLowerCase() === row.email.toLowerCase(),
            ) ? (
              <button className="btn ghost" onClick={() => void mergeExact(row)}>
                Merge exact email match
              </button>
            ) : null}
          </article>
        ))}
      </div>
    </div>
  );
}
