import dns from "node:dns/promises";
import net from "node:net";

export interface HostPolicy {
  /** Test-only. Production sweeps never set this. */
  allowPrivateHosts?: boolean;
  allowlist?: string[];
}

function ipv4ToInt(ip: string): number {
  return ip.split(".").reduce((sum, part) => (sum << 8) + Number(part), 0) >>> 0;
}

function inCidr(ip: string, base: string, bits: number): boolean {
  const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
  return (ipv4ToInt(ip) & mask) === (ipv4ToInt(base) & mask);
}

export function isBlockedAddress(ip: string): boolean {
  if (net.isIP(ip) === 6) {
    const normalized = ip.toLowerCase();
    return (
      normalized === "::1" ||
      normalized.startsWith("fc") ||
      normalized.startsWith("fd") ||
      normalized.startsWith("fe80:")
    );
  }
  if (net.isIP(ip) !== 4) return true;
  return (
    inCidr(ip, "127.0.0.0", 8) ||
    inCidr(ip, "10.0.0.0", 8) ||
    inCidr(ip, "172.16.0.0", 12) ||
    inCidr(ip, "192.168.0.0", 16) ||
    inCidr(ip, "169.254.0.0", 16) ||
    inCidr(ip, "0.0.0.0", 8)
  );
}

export function registrableDomain(hostname: string): string {
  const host = hostname.toLowerCase().replace(/\.$/, "");
  const parts = host.split(".").filter(Boolean);
  if (parts.length <= 2) return host;
  const lastTwo = parts.slice(-2).join(".");
  if (["co.uk", "com.au", "co.jp", "com.br"].includes(lastTwo)) {
    return parts.slice(-3).join(".");
  }
  return lastTwo;
}

export function assertPublicHttpsUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("Sweep targets must be full https URLs");
  }
  const host = url.hostname.toLowerCase();
  if (url.protocol !== "https:") throw new Error("Sweep targets must use https");
  if (host === "localhost" || host.endsWith(".local") || host.endsWith(".localhost")) {
    throw new Error(`Refusing local host ${host}`);
  }
  if (net.isIP(host) && isBlockedAddress(host)) {
    throw new Error(`Refusing private host ${host}`);
  }
  return url;
}

export async function assertSweepUrl(
  raw: string,
  sourceUrl: string,
  policy: HostPolicy = {},
  lookup: (host: string) => Promise<string[]> = async (host) =>
    (await dns.lookup(host, { all: true })).map((item) => item.address),
): Promise<URL> {
  const url = new URL(raw);
  const source = new URL(sourceUrl);
  const host = url.hostname.toLowerCase();
  if (host.endsWith(".local") || host === "localhost") {
    if (!policy.allowPrivateHosts) throw new Error(`Refusing local host ${host}`);
  }
  const allowed = new Set(
    [registrableDomain(source.hostname), ...(policy.allowlist ?? [])].map((item) =>
      item.toLowerCase(),
    ),
  );
  const domain = registrableDomain(host);
  if (!allowed.has(domain) && !policy.allowlist?.includes(host)) {
    throw new Error(
      `Refusing ${host}; careers links must stay on ${registrableDomain(source.hostname)}`,
    );
  }
  if (url.protocol !== "https:" && !(policy.allowPrivateHosts && url.protocol === "http:")) {
    throw new Error("Careers sweeps only follow https links");
  }
  const addresses = net.isIP(host) ? [host] : await lookup(host);
  if (!policy.allowPrivateHosts && addresses.some((address) => isBlockedAddress(address))) {
    throw new Error(`Refusing ${host}; it resolves to a private or local address`);
  }
  return url;
}
