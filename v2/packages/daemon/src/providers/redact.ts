import crypto from "node:crypto";

const START = "(?<![\\p{L}\\p{N}])";
const END = "(?![\\p{L}\\p{N}])";

const NAME_STOPLIST = new Set([
  "cloud",
  "user",
  "security",
  "architect",
  "engineer",
  "developer",
  "manager",
  "lead",
  "admin",
  "data",
  "multi",
  "hybrid",
  "remote",
  "principal",
  "senior",
  "junior",
  "staff",
  "product",
  "design",
  "analyst",
  "consultant",
  "director",
  "officer",
  "specialist",
  "aws",
  "azure",
  "linux",
  "python",
  "java",
  "react",
  "node",
  "sql",
  "name",
  "email",
  "phone",
]);

function bounded(source: string, flags = "giu"): RegExp {
  return new RegExp(`${START}(?:${source})${END}`, flags);
}

const EMAIL_RE = bounded("[\\p{L}\\p{N}._%+-]+@[\\p{L}\\p{N}.-]+\\.[\\p{L}]{2,}");
const PROFILE_URL_RE =
  /https?:\/\/(?:[\w-]+\.)?(?:linkedin\.com|github\.com|xing\.com)\/[^\s)>\]]+/giu;
const DOB_RE =
  /(?:date of birth|d\.?o\.?b\.?|born(?:\s+on)?|ημερομηνία γέννησης|γεννήθηκε)\s*[:-]?\s*(?:\d{1,2}[./-]\d{1,2}[./-]\d{2,4}|\d{1,2}\s+(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{4})/giu;
const EMIRATES_ID_RE = bounded("784[-\\s]?\\d{4}[-\\s]?\\d{7}[-\\s]?\\d");
const AFM_RE = /(?:ΑΦΜ|AFM)\s*[:#]?\s*\d{9}/giu;
const PASSPORT_LABEL_RE = /(?:passport|διαβατήριο)\s*[:#]?\s*[A-Z0-9]{6,9}/giu;
const PASSPORT_RE = bounded("[A-Z]{1,2}\\d{6,9}");
const SSN_RE = bounded("\\d{3}-\\d{2}-\\d{4}");
const PHONE_RE = /(?<![\p{L}\p{N}])(?:\+?\d[\d\s().-]{7,}\d)(?![\p{L}\p{N}])/gu;
const ADDRESS_RE = new RegExp(
  [
    `${START}\\d{1,5}\\s+[A-Za-z0-9.'-]+(?:\\s+[A-Za-z0-9.'-]+){0,4}\\s+(?:Street|St|Road|Rd|Avenue|Ave|Boulevard|Blvd|Lane|Ln|Drive|Dr|Way|Court|Ct)${END}\\.?`,
    `${START}(?:Villa|Apt|Apartment|Office|Flat)\\s*\\d+[A-Za-z]?${END}`,
    `${START}(?:[A-Z][A-Za-z0-9.'-]+\\s+){0,3}(?:Tower|Building|Residence)${END}`,
    `${START}(?:PO Box|P\\.O\\. Box)\\s*\\d+${END}`,
    `${START}[A-Z][A-Za-z]+(?:\\s+[A-Z][A-Za-z]+)?\\s*,\\s*(?:Dubai|Abu Dhabi|Sharjah|Ajman|Fujairah|Ras Al Khaimah|Umm Al Quwain)${END}`,
    `${START}(?:Al\\s+)?[A-Z][A-Za-z]+(?:\\s+[A-Za-z0-9]+)*\\s+\\d+\\s*,\\s*(?:Dubai|Abu Dhabi|Sharjah|Ajman|Fujairah|Ras Al Khaimah|Umm Al Quwain)${END}`,
    `${START}(?:Οδός|Οδος|Λεωφόρος|Λεωφορος)\\s+[\\p{L}.'-]+(?:\\s+[\\p{L}.'-]+){0,3}\\s+\\d+${END}`,
    `${START}ΤΚ\\s*\\d{3}\\s?\\d{2}${END}`,
    `${START}\\d{1,5}\\s+[\\p{L}.'-]+(?:\\s+[\\p{L}.'-]+){0,3}\\s+(?:street|st|road)${END}`,
  ].join("|"),
  "giu",
);

const GREEK_TO_LATIN: Record<string, string> = {
  α: "a",
  β: "v",
  γ: "g",
  δ: "d",
  ε: "e",
  ζ: "z",
  η: "i",
  θ: "th",
  ι: "i",
  κ: "k",
  λ: "l",
  μ: "m",
  ν: "n",
  ξ: "x",
  ο: "o",
  π: "p",
  ρ: "r",
  σ: "s",
  ς: "s",
  τ: "t",
  υ: "y",
  φ: "f",
  χ: "ch",
  ψ: "ps",
  ω: "o",
};

export interface RedactionResult {
  text: string;
  map: Record<string, string>;
  nonce: string;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function fold(value: string): string {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

function greekEndings(value: string): string[] {
  const folded = value.normalize("NFC");
  const lower = folded.toLocaleLowerCase("el");
  const endings: string[] = [];
  const swap = (suffix: string, replacements: string[]) => {
    if (!lower.endsWith(suffix)) return;
    const stem = folded.slice(0, folded.length - suffix.length);
    for (const replacement of replacements) endings.push(stem + replacement);
  };
  swap("ος", ["ο", "ου", "ε"]);
  swap("ης", ["η"]);
  swap("ας", ["α"]);
  return endings;
}

function transliterateGreek(value: string): string {
  const folded = fold(value).replace(/ου/g, "ou").replace(/αι/g, "ai").replace(/ει/g, "ei");
  return [...folded].map((char) => GREEK_TO_LATIN[char] ?? char).join("");
}

function isLatinToken(value: string): boolean {
  return /[A-Za-z]/.test(value) && !/[\u0370-\u03FF]/.test(value);
}

function latinCapitalized(value: string): boolean {
  return value.split(/\s+/).every((word) => {
    if (!isLatinToken(word)) return true;
    const first = word[0] ?? "";
    return first === first.toUpperCase() && first !== first.toLowerCase();
  });
}

function usableNamePart(part: string): boolean {
  if (part.length < 2) return false;
  if (!isLatinToken(part)) return true;
  if (!latinCapitalized(part)) return false;
  return !NAME_STOPLIST.has(fold(part));
}

export function namesFromCv(text: string | null | undefined): string[] {
  if (!text?.trim()) return [];
  const names = new Set<string>();
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const consider = (value: string) => {
    const parts = value.split(/\s+/).filter(Boolean);
    if (parts.length < 2 || parts.length > 4) return;
    if (!parts.every((part) => usableNamePart(part))) return;
    names.add(value);
  };
  const header = ((lines[0] ?? "").split(/[.,|•]/)[0]?.trim() ?? "").replace(
    /^(?:name|full name|candidate)\s*:\s*/i,
    "",
  );
  consider(header);
  const labeled = /^(?:name|full name|candidate)\s*:\s*(.+)$/im.exec(text);
  if (labeled?.[1]) consider(labeled[1].trim().split(/[.,|]/)[0]?.trim() ?? "");
  for (const line of lines.slice(-8)) {
    const signOff = /^(?:regards|best|sincerely|thanks|thank you)[, ]+(.+)$/i.exec(line);
    if (signOff?.[1]) consider(signOff[1].trim());
    else if (!line.includes(":")) consider(line);
  }
  return [...names];
}

export function expandKnownNames(names: string[]): string[] {
  const out = new Set<string>();
  for (const raw of names) {
    const name = raw.trim();
    if (name.length < 2) continue;
    const parts = name.split(/\s+/).filter((part) => part.length >= 2);
    const variants = [name, fold(name), transliterateGreek(name)];
    for (const part of parts) {
      if (!usableNamePart(part) && isLatinToken(part)) continue;
      if (isLatinToken(part)) variants.push(part);
      else variants.push(part, fold(part), transliterateGreek(part), ...greekEndings(part));
    }
    if (parts.length > 1) {
      variants.push(parts.map((part) => transliterateGreek(part)).join(" "));
    }
    for (const variant of variants) {
      if (variant.trim().length >= 2) out.add(variant.trim());
    }
  }
  return [...out].sort((a, b) => b.length - a.length);
}

export function redactPersonalDetails(text: string, names: string[] = []): RedactionResult {
  const nonce = crypto.randomBytes(8).toString("hex");
  const map: Record<string, string> = {};
  const counters = { EMAIL: 0, PHONE: 0, NAME: 0, ADDR: 0, ID: 0, URL: 0, DOB: 0 };
  const seen = new Map<string, string>();

  const replace = (kind: keyof typeof counters, original: string): string => {
    const key = `${kind}:${fold(original)}`;
    const existing = seen.get(key);
    if (existing) return existing;
    counters[kind] += 1;
    const placeholder = `[[JS_${nonce}_${kind}_${counters[kind]}]]`;
    seen.set(key, placeholder);
    map[placeholder] = original;
    return placeholder;
  };

  let next = text.replace(PROFILE_URL_RE, (match) => replace("URL", match));
  next = next.replace(EMAIL_RE, (match) => replace("EMAIL", match));
  next = next.replace(DOB_RE, (match) => replace("DOB", match));
  next = next.replace(EMIRATES_ID_RE, (match) => replace("ID", match));
  next = next.replace(AFM_RE, (match) => replace("ID", match));
  next = next.replace(PASSPORT_LABEL_RE, (match) => replace("ID", match));
  next = next.replace(PASSPORT_RE, (match) => replace("ID", match));
  next = next.replace(SSN_RE, (match) => replace("ID", match));
  next = next.replace(PHONE_RE, (match) => replace("PHONE", match));
  next = next.replace(ADDRESS_RE, (match) => replace("ADDR", match));

  for (const name of expandKnownNames(names)) {
    const pattern = new RegExp(`${START}${escapeRegExp(name)}${END}`, "giu");
    next = next.replace(pattern, (match) => {
      if (isLatinToken(match) && !latinCapitalized(match)) return match;
      if (!match.includes(" ") && NAME_STOPLIST.has(fold(match))) return match;
      return replace("NAME", match);
    });
  }
  return { text: next, map, nonce };
}

export function humanizePlaceholders(text: string, map: Record<string, string>): string {
  let next = text;
  const tokens = Object.keys(map).sort((a, b) => b.length - a.length);
  for (const token of tokens) {
    const match = /^\[\[JS_[0-9a-f]+_([A-Z]+)_(\d+)\]\]$/.exec(token);
    const label = match ? `[${match[1]} ${match[2]}]` : "[REDACTED]";
    next = next.split(token).join(label);
  }
  return next;
}

export function placeholderCounts(map: Record<string, string>): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const token of Object.keys(map)) {
    const match = /^\[\[JS_[0-9a-f]+_([A-Z]+)_(\d+)\]\]$/.exec(token);
    const kind = match?.[1] ?? "OTHER";
    counts[kind] = (counts[kind] ?? 0) + 1;
  }
  return counts;
}

export function restorePersonalDetails(text: string, map: Record<string, string>): string {
  const tokens = Object.keys(map).sort((a, b) => b.length - a.length);
  let next = text;
  for (const token of tokens) next = next.split(token).join(map[token] ?? token);
  return next;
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
