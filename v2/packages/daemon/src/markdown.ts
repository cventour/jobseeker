export function parseFrontmatter(text: string): { data: Record<string, string>; body: string } {
  const data: Record<string, string> = {};
  const src = String(text ?? "").replace(/\r\n?/g, "\n");
  let body = src;
  const match = /^\uFEFF?---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(src);
  if (match) {
    body = match[2] ?? "";
    for (const line of (match[1] ?? "").split("\n")) {
      if (!line.trim() || line.trim().startsWith("#")) continue;
      const idx = line.indexOf(":");
      if (idx === -1) continue;
      const key = line.slice(0, idx).trim();
      const value = line.slice(idx + 1).trim();
      if (key) data[key] = value;
    }
  }
  return { data, body: body.replace(/^\n+/, "") };
}

export function stringifyFrontmatter(
  data: Record<string, string | number | null | undefined>,
  body = "",
): string {
  const lines = Object.entries(data).map(
    ([k, v]) => `${k}: ${String(v ?? "").replace(/[\r\n]+/g, " ")}`,
  );
  return `---\n${lines.join("\n")}\n---\n\n${body.trim()}\n`;
}

export function parseMarkdownTable(text: string): Record<string, string>[] {
  const src = String(text ?? "").replace(/\r\n?/g, "\n");
  const lines = src.split("\n").filter((line) => line.trim().startsWith("|"));
  if (lines.length < 2) return [];
  const split = (line: string) =>
    line
      .trim()
      .replace(/^\|/, "")
      .replace(/\|$/, "")
      .split("|")
      .map((cell) => cell.trim());
  const headers = split(lines[0] ?? "");
  const rows: Record<string, string>[] = [];
  for (const line of lines.slice(1)) {
    if (/^\|\s*-+/.test(line)) continue;
    const cells = split(line);
    const row: Record<string, string> = {};
    headers.forEach((header, i) => {
      row[header] = cells[i] ?? "";
    });
    rows.push(row);
  }
  return rows;
}

export function stringifyMarkdownTable(headers: string[], rows: Record<string, string>[]): string {
  const head = `| ${headers.join(" | ")} |`;
  const sep = `| ${headers.map(() => "---").join(" | ")} |`;
  const body = rows.map(
    (row) => `| ${headers.map((h) => (row[h] ?? "").replace(/\|/g, "/")).join(" | ")} |`,
  );
  return `${[head, sep, ...body].join("\n")}\n`;
}
