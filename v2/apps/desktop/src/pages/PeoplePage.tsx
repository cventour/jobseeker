import { useEffect, useMemo, useState } from "react";
import { api } from "../lib/api";

interface Person {
  id: string;
  name: string | null;
  company: string | null;
  role: string | null;
  email: string | null;
  lastTouch: string | null;
  nextStep: string | null;
  sources: string[];
}

interface PeoplePayload {
  people: Person[];
  suggestions: Array<{ leftId: string; rightId: string; email: string; reason: string }>;
  merges: Array<{ id: string; keptId: string; absorbedName: string | null }>;
  unmatched: Array<{
    id: string;
    channel: string;
    subject: string;
    preview: string;
    lastMessageAt: string | null;
  }>;
}

export function PeoplePage() {
  const [data, setData] = useState<PeoplePayload | null>(null);
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [attachTo, setAttachTo] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string | null>(null);
  const load = async () => setData(await api<PeoplePayload>("/v1/people"));
  useEffect(() => {
    void load();
  }, []);

  const rows = useMemo(() => {
    const people = data?.people ?? [];
    const needle = query.trim().toLowerCase();
    if (!needle) return people;
    return people.filter((person) =>
      [person.name, person.email, person.company, person.role]
        .filter(Boolean)
        .some((value) => value!.toLowerCase().includes(needle)),
    );
  }, [data, query]);
  const selected = rows.find((person) => person.id === selectedId) ?? rows[0] ?? null;

  if (!data) return <p className="muted pad">Loading people…</p>;

  return (
    <div>
      <header className="page-head">
        <div>
          <h1>People</h1>
          <p>Contacts merge only on an exact email match. Names stay as recorded.</p>
        </div>
      </header>
      {message ? <p className="banner">{message}</p> : null}
      <label className="field">
        Search
        <input value={query} onChange={(event) => setQuery(event.target.value)} />
      </label>
      {data.suggestions.length ? (
        <section className="card stack">
          <h2>Merge suggestions</h2>
          {data.suggestions.map((suggestion) => (
            <div key={`${suggestion.leftId}-${suggestion.rightId}`} className="field-row">
              <p>{suggestion.reason}</p>
              <button
                className="btn ghost"
                onClick={() =>
                  void api("/v1/people/merge", {
                    method: "POST",
                    body: JSON.stringify({
                      leftId: suggestion.leftId,
                      rightId: suggestion.rightId,
                    }),
                  }).then(() => {
                    setMessage("Merged contacts with the same email. Names were not guessed.");
                    return load();
                  })
                }
              >
                Merge
              </button>
            </div>
          ))}
        </section>
      ) : null}
      {(data.unmatched ?? []).length ? (
        <section className="card stack">
          <h2>Unmatched</h2>
          <p className="muted">
            These chat threads stayed on this machine because they did not match a person. Attach
            one before it can appear in a cloud brief.
          </p>
          {data.unmatched.map((thread) => (
            <div key={thread.id} className="stack">
              <p>
                <strong>{thread.subject}</strong> · {thread.channel}
              </p>
              <p className="muted">{thread.preview || "No preview recorded"}</p>
              <div className="field-row">
                <select
                  value={attachTo[thread.id] ?? ""}
                  onChange={(event) =>
                    setAttachTo((current) => ({ ...current, [thread.id]: event.target.value }))
                  }
                >
                  <option value="">Choose a person</option>
                  {data.people.map((person) => (
                    <option key={person.id} value={person.id}>
                      {person.name ?? person.email ?? "Unnamed contact"}
                    </option>
                  ))}
                </select>
                <button
                  className="btn ghost"
                  disabled={!attachTo[thread.id]}
                  onClick={() =>
                    void api("/v1/people/unmatched/attach", {
                      method: "POST",
                      body: JSON.stringify({
                        conversationId: thread.id,
                        contactId: attachTo[thread.id],
                      }),
                    }).then(() => {
                      setMessage("Thread attached. Names were not guessed.");
                      return load();
                    })
                  }
                >
                  Attach
                </button>
              </div>
            </div>
          ))}
        </section>
      ) : null}
      {data.merges.length ? (
        <section className="card stack">
          <h2>Recent merges</h2>
          {data.merges.map((merge) => (
            <div key={merge.id} className="field-row">
              <p>Merged {merge.absorbedName ?? "a contact"} into the kept record.</p>
              <button
                className="btn ghost"
                onClick={() =>
                  void api(`/v1/people/merge/${merge.id}/undo`, { method: "POST" }).then(() => {
                    setMessage("Merge undone.");
                    return load();
                  })
                }
              >
                Undo merge
              </button>
            </div>
          ))}
        </section>
      ) : null}
      <div className="split">
        <table className="data-table">
          <thead>
            <tr>
              <th>Name</th>
              <th>Email</th>
              <th>Sources</th>
              <th>Last touch</th>
              <th>Next step</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((person) => (
              <tr
                key={person.id}
                className={selected?.id === person.id ? "active" : ""}
                onClick={() => setSelectedId(person.id)}
              >
                <td>{person.name ?? "Name not recorded"}</td>
                <td>{person.email ?? "No email recorded"}</td>
                <td>{person.sources.join(", ")}</td>
                <td>{person.lastTouch ?? "None recorded"}</td>
                <td>{person.nextStep ?? "None recorded"}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {selected ? (
          <aside className="card stack">
            <h2>{selected.name ?? selected.email ?? "Unnamed contact"}</h2>
            <p>
              {selected.role ?? "Role not recorded"} · {selected.company ?? "Company not recorded"}
            </p>
            <p>{selected.email ?? "No email recorded"}</p>
            <p>Sources: {selected.sources.join(", ")}</p>
            <p>Last touch: {selected.lastTouch ?? "None recorded"}</p>
            <p>Next step: {selected.nextStep ?? "None recorded"}</p>
          </aside>
        ) : null}
      </div>
    </div>
  );
}
