import { api } from "./api";

export async function ensureRedactionAck(): Promise<void> {
  const preview = await api<{
    required: boolean;
    notice: string;
    providers: Array<{ provider: string; required: boolean; preview: string }>;
  }>("/v1/redaction/preview");
  for (const item of preview.providers.filter((entry) => entry.required)) {
    const accepted = window.confirm(
      `${preview.notice}\n\n${item.provider} preview of the text that would be sent:\n\n${item.preview.slice(0, 1200)}`,
    );
    if (!accepted) throw new Error("Cloud call cancelled until the redaction preview is accepted.");
    await api("/v1/redaction/ack", {
      method: "POST",
      body: JSON.stringify({ provider: item.provider }),
    });
  }
}
