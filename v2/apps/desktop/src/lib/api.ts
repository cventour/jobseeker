export interface DaemonConnection {
  baseUrl: string;
  token: string;
}

function inTauri(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

async function tauriConnection(): Promise<DaemonConnection | null> {
  if (!inTauri()) return null;
  const { invoke } = await import("@tauri-apps/api/core");
  return await invoke<DaemonConnection>("daemon_connection");
}

export async function resolveConnection(): Promise<DaemonConnection> {
  const fromTauri = await tauriConnection();
  if (fromTauri?.token) return fromTauri;
  const token =
    sessionStorage.getItem("jobseeker.token") ||
    new URLSearchParams(window.location.search).get("token") ||
    "";
  if (token) sessionStorage.setItem("jobseeker.token", token);
  return { baseUrl: "", token };
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const conn = await resolveConnection();
  const headers = new Headers(init.headers);
  if (conn.token) headers.set("authorization", `Bearer ${conn.token}`);
  if (init.body && !headers.has("content-type")) headers.set("content-type", "application/json");
  const response = await fetch(`${conn.baseUrl}${path}`, {
    ...init,
    headers,
    credentials: "include",
  });
  const body = (await response.json()) as T & { error?: string };
  if (!response.ok) throw new Error(body.error || `Request failed (${response.status})`);
  return body;
}
