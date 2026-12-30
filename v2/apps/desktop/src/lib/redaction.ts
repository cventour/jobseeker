import { api } from "./api";

export async function ensureRedactionAck(): Promise<void> {
  const preview = await api<{
    provider: string;
    required: boolean;
    notice: string;
    preview: string;
  }>("/v1/redaction/preview");
  if (!preview.required) return;
  const accepted = window.confirm(
    `${preview.notice}\n\nPreview of the text that would be sent:\n\n${preview.preview.slice(0, 1200)}`,
  );
  if (!accepted) throw new Error("Cloud call cancelled until the redaction preview is accepted.");
  await api("/v1/redaction/ack", {
    method: "POST",
    body: JSON.stringify({ provider: preview.provider }),
  });
}
