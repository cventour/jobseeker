const SECRET_KEYS = /(api[_-]?key|authorization|token|secret|password|bearer)/i;


export function redactSecrets(value: unknown): unknown {
  if (typeof value === "string") {
    return value.replace(/(bearer\s+)[a-z0-9._-]+/gi, "$1[redacted]");
  }
  if (Array.isArray(value)) return value.map(redactSecrets);
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = SECRET_KEYS.test(k) ? "[redacted]" : redactSecrets(v);
    }
    return out;
  }
  return value;
}

export function logLine(message: string, extra?: unknown): void {
  const payload = extra === undefined ? "" : ` ${JSON.stringify(redactSecrets(extra))}`;
  process.stderr.write(`[jobseeker-v2] ${message}${payload}\n`);
}
