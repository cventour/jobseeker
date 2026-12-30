import { useEffect, useMemo, useState } from "react";
import { api } from "./lib/api";
import { ApprovalsPage } from "./pages/ApprovalsPage";
import { PeoplePage } from "./pages/PeoplePage";
import { PipelinePage } from "./pages/PipelinePage";
import { PrivacyPage } from "./pages/PrivacyPage";
import { RolesPage } from "./pages/RolesPage";
import { SettingsPage } from "./pages/SettingsPage";
import { TodayPage } from "./pages/TodayPage";

export type Route = "today" | "roles" | "pipeline" | "approvals" | "people" | "privacy" | "settings";

const NAV: { id: Route; label: string }[] = [
  { id: "today", label: "Today" },
  { id: "roles", label: "Roles" },
  { id: "pipeline", label: "Pipeline" },
  { id: "approvals", label: "Approvals" },
  { id: "people", label: "People" },
  { id: "privacy", label: "Privacy" },
];

export function App() {
  const [route, setRoute] = useState<Route>("today");
  const [roleId, setRoleId] = useState<string | null>(null);
  const [approvalId, setApprovalId] = useState<string | null>(null);
  const [name, setName] = useState("Alex Carter");
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const boot = async () => {
      try {
        const status = await api<{ counts: Record<string, number> }>("/v1/status").catch(() => null);
        if (!status) {
          await api("/v1/today");
        }
        const today = await api<{ profile: { display_name: string | null }; brief: unknown }>(
          "/v1/today",
        );
        if (!today.brief) {
          await api("/v1/seed", { method: "POST" });
        }
        const refreshed = await api<{ profile: { display_name: string | null } }>("/v1/today");
        setName(refreshed.profile.display_name || "Alex Carter");
        setReady(true);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Could not reach the local daemon");
      }
    };
    void boot();
  }, []);

  const initials = useMemo(
    () =>
      name
        .split(" ")
        .map((part) => part[0])
        .join("")
        .slice(0, 2)
        .toUpperCase(),
    [name],
  );

  const openRole = (id: string) => {
    setRoleId(id);
    setRoute("roles");
  };
  const openApproval = (id: string) => {
    setApprovalId(id);
    setRoute("approvals");
  };

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">
          <img src="/icon.svg" alt="" width={36} height={36} />
          <div>
            <strong>JobSeeker</strong>
            <span>2.0 · Local</span>
          </div>
        </div>
        <nav>
          {NAV.map((item) => (
            <button
              key={item.id}
              className={route === item.id ? "nav active" : "nav"}
              onClick={() => setRoute(item.id)}
            >
              <NavIcon name={item.id} />
              {item.label}
            </button>
          ))}
        </nav>
        <div className="sidebar-foot">
          <p className="stored">Stored on this device</p>
          <p className="muted">Local data + Markdown export</p>
          <button className="profile" onClick={() => setRoute("settings")}>
            <span className="avatar">{initials}</span>
            <span>
              <strong>{name}</strong>
              <em>Sample profile</em>
            </span>
          </button>
        </div>
      </aside>
      <main className="main">
        {error ? (
          <div className="banner error">
            {error}. If the daemon is not running, start it with <code>npm run dev:daemon</code> from{" "}
            <code>v2/</code>.
          </div>
        ) : null}
        {!ready && !error ? <p className="muted pad">Loading local memory…</p> : null}
        {ready && route === "today" ? (
          <TodayPage onOpenRole={openRole} onOpenApproval={openApproval} />
        ) : null}
        {ready && route === "roles" ? (
          <RolesPage selectedId={roleId} onSelect={setRoleId} />
        ) : null}
        {ready && route === "pipeline" ? <PipelinePage /> : null}
        {ready && route === "approvals" ? (
          <ApprovalsPage selectedId={approvalId} onSelect={setApprovalId} />
        ) : null}
        {ready && route === "people" ? <PeoplePage /> : null}
        {ready && route === "privacy" ? <PrivacyPage /> : null}
        {ready && route === "settings" ? <SettingsPage /> : null}
      </main>
    </div>
  );
}

function NavIcon({ name }: { name: Route }) {
  const paths: Record<Route, string> = {
    today: "M4 6h16M4 12h10M4 18h14",
    roles: "M5 7h14v10H5zM8 7V5h8v2",
    pipeline: "M4 7h6v10H4zM14 7h6v6h-6z",
    approvals: "M5 12l4 4 10-10",
    people: "M12 12a3 3 0 1 0-3-3 3 3 0 0 0 3 3zm-7 8a7 7 0 0 1 14 0",
    privacy: "M12 3l8 4v5c0 5-3.5 8-8 9-4.5-1-8-4-8-9V7z",
    settings: "M12 8a4 4 0 1 0 4 4 4 4 0 0 0-4-4z",
  };
  return (
    <svg className="nav-svg" viewBox="0 0 24 24" aria-hidden="true">
      <path d={paths[name]} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}
