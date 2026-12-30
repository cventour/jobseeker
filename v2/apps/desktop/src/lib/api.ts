import { errorMessage } from "./errors";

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

function takeUrlToken(): string {
  const params = new URLSearchParams(window.location.search);
  const token = params.get("token") ?? "";
  if (token) {
    params.delete("token");
    const next = `${window.location.pathname}${params.toString() ? `?${params}` : ""}${window.location.hash}`;
    window.history.replaceState({}, "", next);
  }
  return token;
}

export async function resolveConnection(): Promise<DaemonConnection> {
  const fromTauri = await tauriConnection();
  if (fromTauri?.token) return fromTauri;
  const token = sessionStorage.getItem("jobseeker.token") || takeUrlToken();
  if (token) sessionStorage.setItem("jobseeker.token", token);
  return { baseUrl: "", token };
}

export async function establishDevSession(token: string): Promise<void> {
  const response = await fetch("/v1/session", {
    method: "POST",
    headers: { authorization: `Bearer ${token}` },
    credentials: "include",
  });
  if (!response.ok) throw new Error("Could not start a development session");
  sessionStorage.setItem("jobseeker.token", token);
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  if (inTauri()) {
    const { invoke } = await import("@tauri-apps/api/core");
    try {
      return await invoke<T>("daemon_request", {
        method: init.method ?? "GET",
        path,
        body: typeof init.body === "string" ? init.body : null,
      });
    } catch (error) {
      throw new Error(errorMessage(error, "Request failed"));
    }
  }
  const conn = await resolveConnection();
  const headers = new Headers(init.headers);
  if (conn.token) headers.set("authorization", `Bearer ${conn.token}`);
  if (init.body && !headers.has("content-type")) headers.set("content-type", "application/json");
  let response: Response;
  try {
    response = await fetch(`${conn.baseUrl}${path}`, {
      ...init,
      headers,
      credentials: "include",
    });
  } catch (error) {
    const detail = error instanceof Error ? error.message : "network error";
    throw new Error(`Could not reach the local daemon (${detail})`);
  }
  const body = (await response.json()) as T & { error?: string };
  if (!response.ok) throw new Error(body.error || `Request failed (${response.status})`);
  return body;
}
