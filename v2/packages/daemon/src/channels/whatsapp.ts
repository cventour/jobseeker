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

function decode(value: string): string {
  return value
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();
}

export function parseWhatsAppChatList(html: string, url = ""): ChatListParse {
  const lower = `${url}\n${html}`.toLowerCase();
  if (
    /qr|scan this code|use whatsapp on your computer|link with phone/.test(lower) &&
    !/data-jobseeker-chat|cell-frame-container|pane-side/.test(lower)
  ) {
    return {
      state: "login",
      chats: [],
      detail: "WhatsApp Web sign-in is required in the JobSeeker browser profile.",
    };
  }

  const chats: ChatPreview[] = [];
  const blocks = html.split(
    /<(?:div|li)\b[^>]*(?:data-jobseeker-chat|cell-frame-container|role="listitem")[^>]*>/i,
  );
  for (const block of blocks.slice(1)) {
    const chunk = block.slice(0, 2500);
    const name = decode(
      chunk.match(/(?:data-jobseeker-name|title)="([^"]+)"/i)?.[1] ??
        chunk.match(/data-jobseeker-name[^>]*>([\s\S]*?)</i)?.[1] ??
        "",
    );
    const preview = decode(
      chunk.match(/data-jobseeker-preview[^>]*>([\s\S]*?)</i)?.[1] ??
        chunk.match(/<span[^>]*dir="ltr"[^>]*>([\s\S]*?)<\/span>/i)?.[1] ??
        "",
    );
    if (!name) continue;
    chats.push({
      name,
      preview,
      unread: /unread|data-jobseeker-unread="true"/i.test(chunk),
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

export function parseWhatsAppExport(text: string, chatName: string): ExportMessage[] {
  const messages: ExportMessage[] = [];
  const line =
    /^\[?(\d{1,4}[./-]\d{1,2}[./-]\d{1,4}),?\s+(\d{1,2}:\d{2}(?::\d{2})?(?:\s*[AP]M)?)\]?\s+(?:-\s+)?([^:]+):\s([\s\S]*)$/i;
  for (const raw of text.split(/\r?\n/)) {
    const match = raw.match(line);
    if (!match) continue;
    messages.push({
      chat: chatName,
      sentAt: `${match[1]} ${match[2]}`,
      from: (match[3] ?? "").trim(),
      body: (match[4] ?? "").trim(),
    });
  }
  return messages;
}

export function chatNameFromExportFile(fileName: string): string {
  return fileName
    .replace(/^WhatsApp Chat with /i, "")
    .replace(/\.txt$/i, "")
    .trim();
}
