import crypto from "node:crypto";
import fs from "node:fs";
import { daemonProof, timingSafeEqualString } from "./auth.js";
import { appPaths } from "./paths.js";

export interface DaemonTarget {
  baseUrl: string;
  token: string;
}

export class DaemonIdentityError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DaemonIdentityError";
  }
}

function isLoopbackHost(host: string): boolean {
  return host === "127.0.0.1" || host === "localhost" || host === "::1";
}

function pidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

export async function findRunningDaemon(home?: string): Promise<DaemonTarget | null> {
  const paths = appPaths(home);
  if (!fs.existsSync(paths.tokenFile) || !fs.existsSync(paths.connectionFile)) return null;

  let connection: { host?: string; port?: number; pid?: number };
  try {
    connection = JSON.parse(fs.readFileSync(paths.connectionFile, "utf8")) as {
      host?: string;
      port?: number;
      pid?: number;
    };
  } catch {
    return null;
  }

  const host = connection.host ?? "127.0.0.1";
  const port = connection.port ?? 47821;
  if (!isLoopbackHost(host)) {
    throw new DaemonIdentityError("Daemon connection file points at a non-loopback host");
  }
  if (typeof connection.pid === "number" && !pidAlive(connection.pid)) {
    try {
      fs.unlinkSync(paths.connectionFile);
    } catch {
      // Stale file already gone.
    }
    return null;
  }

  const token = fs.readFileSync(paths.tokenFile, "utf8").trim();
  const nonce = crypto.randomBytes(16).toString("hex");
  const baseUrl = `http://${host}:${port}`;
  let response: Response;
  try {
    response = await fetch(`${baseUrl}/v1/identify?nonce=${nonce}`, {
      headers: { host: `${host}:${port}` },
      signal: AbortSignal.timeout(800),
    });
  } catch {
    return null;
  }
  if (!response.ok) {
    throw new DaemonIdentityError("Daemon identity check failed");
  }
  const body = (await response.json()) as { proof?: string };
  const expected = daemonProof(token, nonce);
  if (!body.proof || !timingSafeEqualString(body.proof, expected)) {
    throw new DaemonIdentityError(
      "The process on the daemon port did not prove it holds this install token",
    );
  }
  return { baseUrl, token };
}

export async function daemonJson<T>(
  target: DaemonTarget,
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set("authorization", `Bearer ${target.token}`);
  if (init.body && !headers.has("content-type")) headers.set("content-type", "application/json");
  const response = await fetch(`${target.baseUrl}${path}`, {
    ...init,
    headers,
    signal: init.signal ?? AbortSignal.timeout(15000),
  });
  const body = (await response.json()) as T & { error?: string };
  if (response.status === 401) {
    throw new Error("Daemon rejected the install token");
  }
  if (!response.ok) throw new Error(body.error || `Request failed (${response.status})`);
  return body;
}
