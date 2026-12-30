import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { api, establishDevSession, resolveConnection } from "./lib/api";
import { prefetchSettings } from "./lib/settings-cache";
import { RedactionHost } from "./components/RedactionModal";
import { TodayPage } from "./pages/TodayPage";

const ApprovalsPage = lazy(() =>
  import("./pages/ApprovalsPage").then((module) => ({ default: module.ApprovalsPage })),
);
const CvLibraryPage = lazy(() =>
  import("./pages/CvLibraryPage").then((module) => ({ default: module.CvLibraryPage })),
);
const DailyRunPage = lazy(() =>
  import("./pages/DailyRunPage").then((module) => ({ default: module.DailyRunPage })),
);
const OnboardingPage = lazy(() =>
  import("./pages/OnboardingPage").then((module) => ({ default: module.OnboardingPage })),
);
const PeoplePage = lazy(() =>
  import("./pages/PeoplePage").then((module) => ({ default: module.PeoplePage })),
);
const PipelinePage = lazy(() =>
  import("./pages/PipelinePage").then((module) => ({ default: module.PipelinePage })),
);
const PrivacyPage = lazy(() =>
  import("./pages/PrivacyPage").then((module) => ({ default: module.PrivacyPage })),
);
const RolesPage = lazy(() =>
  import("./pages/RolesPage").then((module) => ({ default: module.RolesPage })),
);
const SettingsPage = lazy(() =>
  import("./pages/SettingsPage").then((module) => ({ default: module.SettingsPage })),
);

export type Route =
  "today" | "roles" | "pipeline" | "approvals" | "people" | "cvs" | "run" | "privacy" | "settings";

const NAV: { id: Route; label: string }[] = [
  { id: "today", label: "Today" },
  { id: "roles", label: "Roles" },
  { id: "pipeline", label: "Pipeline" },
  { id: "approvals", label: "Approvals" },
  { id: "people", label: "People" },
  { id: "cvs", label: "CV library" },
  { id: "run", label: "Daily run" },
  { id: "privacy", label: "Privacy" },
  { id: "settings", label: "Settings" },
];

export function App() {
  const [route, setRoute] = useState<Route>("today");
  const [roleId, setRoleId] = useState<string | null>(null);
  const [approvalId, setApprovalId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [edition, setEdition] = useState("2.0 · Local");
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [empty, setEmpty] = useState(false);
  const [onboarding, setOnboarding] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [needsToken, setNeedsToken] = useState(false);
  const [tokenInput, setTokenInput] = useState("");

  const boot = async (): Promise<boolean> => {
    try {
      const conn = await resolveConnection();
      if (!conn.token && !("__TAURI_INTERNALS__" in window)) {
        setNeedsToken(true);
        return true;
      }
      if (conn.token && !("__TAURI_INTERNALS__" in window)) {
        await establishDevSession(conn.token);
      }
      const status = await api<{ empty: boolean; onboardingComplete: boolean }>("/v1/status");
      const today = await api<{ profile: { display_name: string | null } }>("/v1/today");
      setEmpty(status.empty);
      setOnboarding(!status.onboardingComplete);
      setName(today.profile.display_name || "");
      setNeedsToken(false);
      setReady(true);
      setError(null);
      window.setTimeout(() => {
        void prefetchSettings()
          .then((payload) => {
            const cloud = payload.settings.localOnly
              ? null
              : payload.settings.taskModels.cvFit?.provider;
            const labels: Record<string, string> = {
              anthropic: "Anthropic",
              openai: "OpenAI",
              "openai-compatible": "OpenAI-compatible",
            };
            setEdition(
              cloud && cloud !== "mock" && cloud !== "ollama" && cloud !== "lmstudio"
                ? `2.0 · Cloud: ${labels[cloud] ?? cloud}`
                : "2.0 · Local",
            );
          })
          .catch(() => undefined);
        void import("./pages/SettingsPage");
      }, 1500);
      return true;
    } catch {
      return false;
    }
  };

  useEffect(() => {
    let cancelled = false;
    const start = async () => {
      for (let attempt = 0; attempt < 30 && !cancelled; attempt += 1) {
        const ok = await boot();
        if (cancelled) return;
        if (ok) {
          if ("__TAURI_INTERNALS__" in window) {
            const { invoke } = await import("@tauri-apps/api/core");
            await invoke("mark_ready").catch(() => undefined);
          }
          return;
        }
        await new Promise((resolve) => window.setTimeout(resolve, 100));
      }
      if (!cancelled) setError("Could not reach the local daemon");
    };
    void start();
    return () => {
      cancelled = true;
    };
  }, []);

  const initials = useMemo(
    () =>
      name
        .split(" ")
        .map((part) => part[0])
        .join("")
        .slice(0, 2)
        .toUpperCase() || "–",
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
    <div className={onboarding ? "shell onboarding" : "shell"}>
      {onboarding ? null : (
        <aside className="sidebar">
          <div className="brand">
            <img src="/icon.svg" alt="" width={36} height={36} />
            <div>
              <strong>JobSeeker</strong>
              <span>{edition}</span>
            </div>
          </div>
          <nav>
            {NAV.map((item) => (
              <button
                key={item.id}
                className={route === item.id ? "nav active" : "nav"}
                onClick={() => {
                  setNotice(null);
                  setRoute(item.id);
                }}
              >
                <NavIcon name={item.id} />
                {item.label}
              </button>
            ))}
          </nav>
          <div className="sidebar-foot">
            <p className="stored">Stored on this device</p>
            <p className="muted">Local data + Markdown export</p>
            <button
              className={route === "settings" ? "profile active" : "profile"}
              onClick={() => setRoute("settings")}
            >
              <span className="avatar">{initials}</span>
              <span>
                <strong>{name || (empty ? "No profile yet" : "Your profile")}</strong>
                <em>
                  {name ? "Local profile" : empty ? "Import or load sample data" : "Name not set"}
                </em>
              </span>
            </button>
          </div>
        </aside>
      )}
      <main className="main">
        <RedactionHost />
        {needsToken ? (
          <form
            className="card stack"
            onSubmit={(event) => {
              event.preventDefault();
              sessionStorage.setItem("jobseeker.token", tokenInput.trim());
              void boot();
            }}
          >
            <h1>Development sign-in</h1>
            <p>
              Paste the daemon token from the local token file. It is not kept in the address bar.
            </p>
            <input
              type="password"
              value={tokenInput}
              onChange={(event) => setTokenInput(event.target.value)}
              placeholder="Daemon token"
            />
            <button className="btn primary" type="submit">
              Continue
            </button>
          </form>
        ) : null}
        {error ? <div className="banner error">{error}</div> : null}
        {notice ? <div className="banner">{notice}</div> : null}
        {!ready && !error && !needsToken ? <p className="muted pad">Starting…</p> : null}
        <Suspense fallback={<p className="muted pad">Loading…</p>}>
          {ready && onboarding ? (
            <OnboardingPage
              onDone={async () => {
                await boot();
                setRoute("today");
              }}
            />
          ) : null}
          {ready && !onboarding && route === "today" ? (
            <TodayPage
              onOpenRole={openRole}
              onOpenApproval={openApproval}
              onOpenPipeline={() => setRoute("pipeline")}
              onNotice={setNotice}
            />
          ) : null}
          {ready && !onboarding && route === "roles" ? (
            <RolesPage
              selectedId={roleId}
              onSelect={setRoleId}
              onOpenApproval={openApproval}
              onNotice={setNotice}
            />
          ) : null}
          {ready && !onboarding && route === "pipeline" ? <PipelinePage /> : null}
          {ready && !onboarding && route === "approvals" ? (
            <ApprovalsPage selectedId={approvalId} onSelect={setApprovalId} />
          ) : null}
          {ready && !onboarding && route === "people" ? <PeoplePage /> : null}
          {ready && !onboarding && route === "cvs" ? <CvLibraryPage /> : null}
          {ready && !onboarding && route === "run" ? <DailyRunPage /> : null}
          {ready && !onboarding && route === "privacy" ? <PrivacyPage /> : null}
          {ready && !onboarding && route === "settings" ? (
            <SettingsPage
              active
              onImported={async () => {
                await boot();
              }}
            />
          ) : null}
        </Suspense>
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
    cvs: "M7 4h10v16H7z",
    run: "M5 12h14M12 5v14",
    privacy: "M12 3l8 4v5c0 5-3.5 8-8 9-4.5-1-8-4-8-9V7z",
    settings: "M12 8a4 4 0 1 0 4 4 4 4 0 0 0-4-4z",
  };
  return (
    <svg className="nav-svg" viewBox="0 0 24 24" aria-hidden="true">
      <path
        d={paths[name]}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
    </svg>
  );
}
