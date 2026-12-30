import fs from "node:fs";
import { appPaths } from "./paths.js";

export interface DaemonTarget {
  baseUrl: string;
  token: string;
}

export async function findRunningDaemon(home?: string): Promise<DaemonTarget | null> {
  const paths = appPaths(home);
  if (!fs.existsSync(paths.tokenFile) || !fs.existsSync(paths.connectionFile)) return null;
  try {
    const connection = JSON.parse(fs.readFileSync(paths.connectionFile, "utf8")) as {
      host?: string;
      port?: number;
    };
    const token = fs.readFileSync(paths.tokenFile, "utf8").trim();
    const host = connection.host ?? "127.0.0.1";
    const port = connection.port ?? 47821;
    const baseUrl = `http://${host}:${port}`;
    const response = await fetch(`${baseUrl}/v1/health`, {
      headers: { authorization: `Bearer ${token}`, host: `${host}:${port}` },
    });
    if (!response.ok) return null;
    return { baseUrl, token };
  } catch {
    return null;
  }
}

export async function daemonJson<T>(
  target: DaemonTarget,
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set("authorization", `Bearer ${target.token}`);
  if (init.body && !headers.has("content-type")) headers.set("content-type", "application/json");
  const response = await fetch(`${target.baseUrl}${path}`, { ...init, headers });
  const body = (await response.json()) as T & { error?: string };
  if (!response.ok) throw new Error(body.error || `Request failed (${response.status})`);
  return body;
}
