import fs from "node:fs";
import { attr, stripScriptsAndStyles, textContent } from "./html-text.js";

export interface ChatPreview {
  name: string;
  preview: string;
  unread: boolean;
}

export interface ChatListParse {
  state: "ok" | "login" | "layout";
  chats: ChatPreview[];
  detail: string;
}

export interface ExportMessage {
  chat: string;
  sentAt: string;
  from: string;
  body: string;
}

export const MAX_EXPORT_BYTES = 20 * 1024 * 1024;
export const EXPORT_TAIL_MESSAGES = 20;

function decode(value: string): string {
  return textContent(value);
}

function chatRows(html: string): string[] {
  const rows: string[] = [];
  const patterns = [
    /<div\b[^>]*\brole\s*=\s*["']row["'][^>]*>/gi,
    /<(?:div|li)\b[^>]*(?:cell-frame-container|role\s*=\s*["']listitem["'])[^>]*>/gi,
  ];
  for (const pattern of patterns) {
    const matches = [...html.matchAll(pattern)];
    if (matches.length === 0) continue;
    for (let i = 0; i < matches.length; i += 1) {
      const start = (matches[i]?.index ?? 0) + (matches[i]?.[0].length ?? 0);
      const end = matches[i + 1]?.index ?? html.length;
      rows.push(html.slice(start, end));
    }
    if (rows.length) return rows;
  }
  return rows;
}

function previewFromRow(chunk: string, name: string): string {
  const spans = [...chunk.matchAll(/<span\b([^>]*)>([\s\S]*?)<\/span>/gi)];
  for (const span of spans) {
    const attrs = span[1] ?? "";
    if (!/\bdir\s*=\s*["'](?:ltr|rtl|auto)["']/i.test(attrs)) continue;
    const text = decode(span[2] ?? "");
    if (!text || text === name) continue;
    return text;
  }
  return "";
}

export function parseWhatsAppChatList(html: string, url = ""): ChatListParse {
  const visible = stripScriptsAndStyles(html);
  const lower = `${url}\n${visible}`.toLowerCase();
  const hasList =
    /pane-side|role\s*=\s*["']grid["']|cell-frame-container|aria-label=["']chat list["']/i.test(
      visible,
    );
  if (/qr|scan this code|use whatsapp on your computer|link with phone/.test(lower) && !hasList) {
    return {
      state: "login",
      chats: [],
      detail: "WhatsApp Web sign-in is required in the JobSeeker browser profile.",
    };
  }

  const chats: ChatPreview[] = [];
  for (const chunk of chatRows(visible)) {
    const titled = [...chunk.matchAll(/\btitle\s*=\s*["']([^"']+)["']/gi)]
      .map((match) => decode(match[1] ?? ""))
      .find(Boolean);
    const autoName = [...chunk.matchAll(/<span\b([^>]*)>([\s\S]*?)<\/span>/gi)]
      .filter((span) => /\bdir\s*=\s*["']auto["']/i.test(span[1] ?? ""))
      .map((span) => decode(span[2] ?? ""))
      .find(Boolean);
    const name = titled || autoName || attr(chunk, "aria-label");
    if (!name) continue;
    chats.push({
      name,
      preview: previewFromRow(chunk, name),
      unread: /unread/i.test(chunk),
    });
  }

  if (chats.length === 0) {
    return {
      state: "layout",
      chats: [],
      detail: "WhatsApp Web layout changed. No chat previews were read.",
    };
  }
  return { state: "ok", chats, detail: `${chats.length} chats visible.` };
}

const EXPORT_LINE =
  /^\[?(\d{1,4}[./-]\d{1,2}[./-]\d{1,4}),?\s+(\d{1,2}:\d{2}(?::\d{2})?(?:\s*[AP]M)?)\]?\s+(?:-\s+)?([^:]+):\s([\s\S]*)$/i;

export function parseWhatsAppExport(text: string, chatName: string): ExportMessage[] {
  const messages: ExportMessage[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const match = raw.match(EXPORT_LINE);
    if (match) {
      messages.push({
        chat: chatName,
        sentAt: `${match[1]} ${match[2]}`,
        from: (match[3] ?? "").trim(),
        body: (match[4] ?? "").trim(),
      });
      continue;
    }
    const current = messages.at(-1);
    if (current && raw.trim()) current.body = `${current.body}\n${raw}`.trim();
  }
  return messages;
}

export function parseExportTimestamp(sentAt: string): string | null {
  const match = sentAt.match(
    /^(\d{1,4})[./-](\d{1,2})[./-](\d{1,4})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\s*([AP]M))?$/i,
  );
  if (!match) return null;
  let first = Number(match[1]);
  let second = Number(match[2]);
  let year = Number(match[3]);
  if (String(match[1]).length === 4) {
    year = Number(match[1]);
    first = Number(match[2]);
    second = Number(match[3]);
  } else if (year < 100) {
    year += 2000;
  }
  const dayFirst = first > 12;
  const day = dayFirst ? first : second > 12 ? second : first;
  const month = dayFirst ? second : second > 12 ? first : second;
  let hour = Number(match[4]);
  const minute = Number(match[5]);
  const secondOfMinute = Number(match[6] ?? "0");
  const meridiem = match[7]?.toUpperCase();
  if (meridiem === "PM" && hour < 12) hour += 12;
  if (meridiem === "AM" && hour === 12) hour = 0;
  const iso = new Date(Date.UTC(year, month - 1, day, hour, minute, secondOfMinute));
  if (Number.isNaN(iso.getTime())) return null;
  return iso.toISOString();
}

export function readWhatsAppExportFile(filePath: string, chatName: string): ExportMessage[] {
  const stat = fs.statSync(filePath);
  const start = stat.size > MAX_EXPORT_BYTES ? stat.size - MAX_EXPORT_BYTES : 0;
  const fd = fs.openSync(filePath, "r");
  try {
    const buffer = Buffer.alloc(stat.size - start);
    fs.readSync(fd, buffer, 0, buffer.length, start);
    let text = buffer.toString("utf8");
    if (start > 0) {
      const newline = text.indexOf("\n");
      text = newline >= 0 ? text.slice(newline + 1) : "";
    }
    return parseWhatsAppExport(text, chatName).slice(-EXPORT_TAIL_MESSAGES);
  } finally {
    fs.closeSync(fd);
  }
}

export function chatNameFromExportFile(fileName: string): string {
  return fileName
    .replace(/^WhatsApp Chat with /i, "")
    .replace(/\.txt$/i, "")
    .trim();
}
