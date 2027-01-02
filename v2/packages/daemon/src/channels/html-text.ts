export function stripScriptsAndStyles(html: string): string {
  return html
    .replace(/<script\b[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[\s\S]*?<\/style>/gi, " ");
}

export function decodeEntities(value: string): string {
  return value
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, " ");
}

export function textContent(html: string): string {
  return decodeEntities(html.replace(/<[^>]+>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function extractInner(html: string, tag: string, start: number): string {
  const open = new RegExp(`<${tag}\\b`, "gi");
  const close = new RegExp(`</${tag}\\s*>`, "gi");
  let depth = 1;
  let cursor = start;
  while (cursor < html.length && depth > 0) {
    open.lastIndex = cursor;
    close.lastIndex = cursor;
    const nextOpen = open.exec(html);
    const nextClose = close.exec(html);
    if (!nextClose) return html.slice(start);
    if (nextOpen && nextOpen.index < nextClose.index) {
      depth += 1;
      cursor = nextOpen.index + nextOpen[0].length;
      continue;
    }
    depth -= 1;
    if (depth === 0) return html.slice(start, nextClose.index);
    cursor = nextClose.index + nextClose[0].length;
  }
  return html.slice(start);
}

export function innerHtmlByClass(html: string, className: string): string | null {
  const pattern = new RegExp(
    `<([a-zA-Z0-9]+)\\b[^>]*\\bclass\\s*=\\s*["'][^"']*\\b${escapeRegExp(className)}\\b[^"']*["'][^>]*>`,
    "i",
  );
  const match = pattern.exec(html);
  if (!match?.[1]) return null;
  return extractInner(html, match[1], match.index + match[0].length);
}

export function textByClass(html: string, classNames: string[]): string {
  for (const className of classNames) {
    const inner = innerHtmlByClass(html, className);
    if (inner == null) continue;
    const text = textContent(inner);
    if (text) return text;
  }
  return "";
}

export function attr(html: string, name: string): string {
  const match = html.match(new RegExp(`\\b${escapeRegExp(name)}\\s*=\\s*["']([^"']*)["']`, "i"));
  return match?.[1] ? decodeEntities(match[1]).trim() : "";
}
