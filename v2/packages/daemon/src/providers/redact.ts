const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const PHONE_RE = /(?<!\w)(?:\+?\d[\d\s().-]{7,}\d)(?!\w)/g;
const ID_RE =
  /\b(?:\d{3}-\d{2}-\d{4}|[A-Z]{2}\d{2}[A-Z0-9]{11,30}|(?:passport|emirates id|national id|iqama)\s*[:#]?\s*[A-Z0-9-]{5,})\b/gi;
const ADDRESS_RE =
  /\b\d{1,5}\s+[A-Za-z0-9.'-]+(?:\s+[A-Za-z0-9.'-]+){0,4}\s+(?:Street|St|Road|Rd|Avenue|Ave|Boulevard|Blvd|Lane|Ln|Drive|Dr|Way|Court|Ct)\b\.?/gi;
const PLACEHOLDER_RE = /\[\[JS_(?:EMAIL|PHONE|NAME|ADDR|ID)_\d+\]\]/g;

export interface RedactionResult {
  text: string;
  map: Record<string, string>;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function redactPersonalDetails(text: string, names: string[] = []): RedactionResult {
  const map: Record<string, string> = {};
  const counters = { EMAIL: 0, PHONE: 0, NAME: 0, ADDR: 0, ID: 0 };
  const seen = new Map<string, string>();

  const replace = (kind: keyof typeof counters, original: string): string => {
    const key = `${kind}:${original.toLowerCase()}`;
    const existing = seen.get(key);
    if (existing) return existing;
    counters[kind] += 1;
    const placeholder = `[[JS_${kind}_${counters[kind]}]]`;
    seen.set(key, placeholder);
    map[placeholder] = original;
    return placeholder;
  };

  let next = text.replace(EMAIL_RE, (match) => replace("EMAIL", match));
  next = next.replace(ID_RE, (match) => replace("ID", match));
  next = next.replace(PHONE_RE, (match) => replace("PHONE", match));
  next = next.replace(ADDRESS_RE, (match) => replace("ADDR", match));

  const uniqueNames = [
    ...new Set(names.map((name) => name.trim()).filter((name) => name.length >= 2)),
  ].sort((a, b) => b.length - a.length);
  for (const name of uniqueNames) {
    const pattern = new RegExp(`\\b${escapeRegExp(name)}\\b`, "gi");
    next = next.replace(pattern, (match) => replace("NAME", match));
  }
  return { text: next, map };
}

export function restorePersonalDetails(text: string, map: Record<string, string>): string {
  return text.replace(PLACEHOLDER_RE, (placeholder) => map[placeholder] ?? placeholder);
}

export function restoreValue<T>(value: T, map: Record<string, string>): T {
  if (typeof value === "string") return restorePersonalDetails(value, map) as T;
  if (Array.isArray(value)) return value.map((item) => restoreValue(item, map)) as T;
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) out[key] = restoreValue(item, map);
    return out as T;
  }
  return value;
}

export function knownNames(
  displayName: string | null | undefined,
  extra: Array<string | null> = [],
): string[] {
  return [displayName ?? "", ...extra.map((item) => item ?? "")].filter(Boolean);
}
