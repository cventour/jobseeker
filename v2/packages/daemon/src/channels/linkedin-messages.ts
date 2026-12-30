import { stripScriptsAndStyles, textByClass, textContent } from "./html-text.js";

export interface ThreadPreview {
  name: string;
  preview: string;
  unread: boolean;
  threadKey: string;
}

export interface InboxParse {
  state: "ok" | "login" | "layout";
  threads: ThreadPreview[];
  detail: string;
}

function usableName(value: string): string {
  return value.replace(/^Open conversation with\s+/i, "").trim();
}

export function parseLinkedInInbox(html: string, url = ""): InboxParse {
  const visible = stripScriptsAndStyles(html);
  const lower = `${url}\n${visible}`.toLowerCase();
  const hasInbox = /msg-conversation-listitem/.test(visible);
  if (
    /\/login|\/checkpoint|authwall|session_key|sign in to linkedin|join linkedin/.test(lower) &&
    !hasInbox
  ) {
    return {
      state: "login",
      threads: [],
      detail: "LinkedIn sign-in is required in the JobSeeker browser profile.",
    };
  }

  const threads: ThreadPreview[] = [];
  const blocks = visible.split(/<li\b[^>]*msg-conversation-listitem[^>]*>/i);
  for (const block of blocks.slice(1)) {
    const chunk = block.split(/<\/li>/i)[0] ?? "";
    const name = usableName(
      textByClass(chunk, [
        "msg-conversation-listitem__participant-names",
        "msg-conversation-card__participant-names",
      ]),
    );
    const preview = textByClass(chunk, [
      "msg-conversation-card__message-snippet",
      "msg-conversation-listitem__message-snippet",
    ]);
    if (!name) continue;
    const unread = /unread|msg-conversation-card--unread/i.test(chunk);
    threads.push({
      name,
      preview,
      unread,
      threadKey: `linkedin:${name.toLowerCase()}`,
    });
  }

  if (threads.length === 0) {
    const plain = textContent(visible);
    if (/messaging|inbox/i.test(plain) && plain.length > 40) {
      return {
        state: "layout",
        threads: [],
        detail: "LinkedIn messaging layout changed. No thread previews were read.",
      };
    }
    return {
      state: "layout",
      threads: [],
      detail: "LinkedIn messaging page did not contain a readable inbox.",
    };
  }

  return { state: "ok", threads, detail: `${threads.length} thread previews read.` };
}
