import crypto from "node:crypto";
import fs from "node:fs";
import type { IncomingMessage } from "node:http";
import { writePrivateFile } from "./paths.js";

export function loadOrCreateToken(tokenFile: string): string {
  if (fs.existsSync(tokenFile)) {
    const existing = fs.readFileSync(tokenFile, "utf8").trim();
    if (existing.length >= 32) return existing;
  }
  const token = crypto.randomBytes(32).toString("hex");
  writePrivateFile(tokenFile, `${token}\n`);
  return token;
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
  if (header) {
    const match = /^Bearer\s+(\S+)$/i.exec(header);
    if (match?.[1]) return match[1];
  }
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

export function authorize(req: IncomingMessage, token: string): boolean {
  const presented = extractBearer(req);
  if (!presented) return false;
  return timingSafeEqualString(presented, token);
}
