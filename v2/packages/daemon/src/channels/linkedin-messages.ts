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

function textOf(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function decode(value: string): string {
  return value
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

export function parseLinkedInInbox(html: string, url = ""): InboxParse {
  const lower = `${url}\n${html}`.toLowerCase();
  if (
    /\/login|\/checkpoint|authwall|session_key|sign in to linkedin|join linkedin/.test(lower) &&
    !/msg-conversation-listitem|data-jobseeker-thread/.test(lower)
  ) {
    return {
      state: "login",
      threads: [],
      detail: "LinkedIn sign-in is required in the JobSeeker browser profile.",
    };
  }

  const threads: ThreadPreview[] = [];
  const blocks = html.split(/<li\b[^>]*(?:msg-conversation-listitem|data-jobseeker-thread)[^>]*>/i);
  for (const block of blocks.slice(1)) {
    const chunk = block.split(/<\/li>/i)[0] ?? "";
    const name =
      decode(
        chunk.match(
          /(?:msg-conversation-card__participant-names|data-jobseeker-name)[^>]*>([\s\S]*?)</i,
        )?.[1] ?? "",
      ) || decode(chunk.match(/aria-label="([^"]+)"/i)?.[1] ?? "");
    const preview = decode(
      chunk.match(
        /(?:msg-conversation-card__message-snippet|data-jobseeker-preview)[^>]*>([\s\S]*?)</i,
      )?.[1] ?? "",
    );
    if (!name) continue;
    const unread = /unread|msg-conversation-card--unread|data-jobseeker-unread="true"/i.test(chunk);
    threads.push({
      name,
      preview,
      unread,
      threadKey: `linkedin:${name.toLowerCase()}`,
    });
  }

  if (threads.length === 0) {
    const plain = textOf(html);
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
