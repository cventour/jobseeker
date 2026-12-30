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
