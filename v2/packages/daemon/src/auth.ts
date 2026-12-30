import crypto from "node:crypto";
import fs from "node:fs";
import type { IncomingMessage } from "node:http";
import { writePrivateFile } from "./paths.js";

const sessions = new Map<string, number>();
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;

export function loadOrCreateToken(tokenFile: string): string {
  if (fs.existsSync(tokenFile)) {
    const existing = fs.readFileSync(tokenFile, "utf8").trim();
    if (existing.length >= 32) return existing;
  }
  const token = crypto.randomBytes(32).toString("hex");
  writePrivateFile(tokenFile, `${token}\n`);
  return token;
}

export function daemonProof(token: string, nonce: string): string {
  return crypto.createHmac("sha256", token).update(nonce).digest("hex");
}

export function timingSafeEqualString(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length) {
    crypto.timingSafeEqual(left, left);
    return false;
  }
  return crypto.timingSafeEqual(left, right);
}

export function extractBearer(req: IncomingMessage): string | null {
  const header = req.headers.authorization;
  if (!header) return null;
  const match = /^Bearer\s+(\S+)$/i.exec(header);
  return match?.[1] ?? null;
}

export function extractSession(req: IncomingMessage): string | null {
  const cookie = req.headers.cookie;
  if (!cookie) return null;
  const part = cookie
    .split(";")
    .map((item) => item.trim())
    .find((item) => item.startsWith("js_session="));
  return part ? decodeURIComponent(part.slice("js_session=".length)) : null;
}

export function isLoopbackAddress(address: string | undefined): boolean {
  if (!address) return false;
  return (
    address === "127.0.0.1" ||
    address === "::1" ||
    address === ":ffff:127.0.0.1" ||
    address.startsWith("127.")
  );
}

export function hostAllowed(req: IncomingMessage, port: number): boolean {
  const host = req.headers.host?.toLowerCase();
  if (!host) return false;
  return host === `127.0.0.1:${port}` || host === `localhost:${port}`;
}

export function createSession(): string {
  const id = crypto.randomBytes(32).toString("hex");
  sessions.set(id, Date.now() + SESSION_TTL_MS);
  return id;
}

export function sessionValid(id: string | null): boolean {
  if (!id) return false;
  const expires = sessions.get(id);
  if (!expires) return false;
  if (expires < Date.now()) {
    sessions.delete(id);
    return false;
  }
  return true;
}

export function authorize(req: IncomingMessage, token: string): boolean {
  const presented = extractBearer(req);
  if (presented && timingSafeEqualString(presented, token)) return true;
  return sessionValid(extractSession(req));
}

export const ALLOWED_ORIGINS = new Set([
  "http://127.0.0.1:5173",
  "http://localhost:5173",
  "http://tauri.localhost",
  "https://tauri.localhost",
  "tauri://localhost",
]);

export function originAllowed(origin: string | undefined, hostHeader?: string): boolean {
  if (!origin) return true;
  if (ALLOWED_ORIGINS.has(origin)) return true;
  if (!hostHeader) return false;
  return origin === `http://${hostHeader}` || origin === `https://${hostHeader}`;
}
