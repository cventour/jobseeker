import { api } from "./api";

export interface RedactionPreview {
  notice: string;
  provider: string;
  task: string;
  required: boolean;
  original: string;
  outbound: string;
  display: string;
  counts: Record<string, number>;
}

type Ask = (preview: RedactionPreview) => Promise<boolean>;

let ask: Ask | null = null;

export function bindRedactionModal(next: Ask | null): void {
  ask = next;
}

export async function ensureRedactionAck(input: {
  task: "cvFit" | "morningBrief" | "draft";
  roleId?: string;
}): Promise<void> {
  const settings = await api<{
    settings: { taskModels: Record<string, { provider: string }> };
  }>("/v1/settings");
  const provider = settings.settings.taskModels[input.task]?.provider;
  if (!provider || provider === "mock" || provider === "ollama" || provider === "lmstudio") return;
  const query = new URLSearchParams({ provider, task: input.task });
  if (input.roleId) query.set("roleId", input.roleId);
  const preview = await api<RedactionPreview>(`/v1/redaction/preview?${query.toString()}`);
  if (!preview.required) return;
  if (!ask) throw new Error("Redaction preview is not ready.");
  const accepted = await ask(preview);
  if (!accepted) throw new Error("Cloud call cancelled until the redaction preview is accepted.");
}
