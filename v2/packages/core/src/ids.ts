const ID_RE = /^[a-z][a-z0-9_]{1,80}$/;

export function isSafeId(value: string): boolean {
  return ID_RE.test(value);
}

export function assertSafeId(value: string, label = "id"): string {
  if (!isSafeId(value)) {
    throw new Error(`Invalid ${label}`);
  }
  return value;
}

export function newId(prefix: string): string {
  const safePrefix = prefix.replace(/[^a-z]/g, "").slice(0, 12) || "id";
  const rand = crypto.randomUUID().replace(/-/g, "").slice(0, 12);
  return `${safePrefix}_${rand}`;
}

/** Turn an imported or user-supplied id into a filesystem-safe identifier. */
export function normalizeId(raw: string, prefix = "id"): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 80);
  if (isSafeId(cleaned)) return cleaned;
  let hash = 2166136261;
  for (const char of raw) {
    hash ^= char.charCodeAt(0);
    hash = Math.imul(hash, 16777619);
  }
  const safePrefix = prefix.replace(/[^a-z]/g, "").slice(0, 12) || "id";
  return `${safePrefix}_${(hash >>> 0).toString(16)}`;
}

export function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

export function isExactHttpsHost(value: string, hostname: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.hostname === hostname;
  } catch {
    return false;
  }
}

export function isLoopbackHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    if (url.protocol !== "http:" && url.protocol !== "https:") return false;
    return (
      url.hostname === "127.0.0.1" ||
      url.hostname === "localhost" ||
      url.hostname === "::1" ||
      url.hostname === "[::1]"
    );
  } catch {
    return false;
  }
}
