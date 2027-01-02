export interface DailyRunStepSummary {
  id: string;
  status: string;
  error: string | null;
  result?: {
    stored?: number;
    errors?: Array<{ url: string; error: string }>;
    scored?: string[];
    queued?: string[];
    gmail?: { stored?: number; skipped?: boolean; error?: string; detail?: string };
    calendar?: { stored?: number; skipped?: boolean; error?: string; detail?: string };
  } | null;
}

export function dailyRunSummary(step: DailyRunStepSummary): string {
  const result = step.result;
  if (step.id === "sync") {
    const gmail = result?.gmail?.stored ?? 0;
    const calendar = result?.calendar?.stored ?? 0;
    if (step.status === "skipped") return "Google is not set up";
    if (step.status === "failed") {
      const detail =
        step.error ||
        result?.gmail?.error ||
        result?.calendar?.error ||
        result?.gmail?.detail ||
        result?.calendar?.detail ||
        "This step failed";
      return [
        ...new Set(
          detail
            .split("; ")
            .map((part) => part.trim())
            .filter(Boolean),
        ),
      ].join("; ");
    }
    return `${gmail} threads synced, ${calendar} events synced`;
  }
  if (step.id === "sweep") {
    const found = result?.stored ?? 0;
    const failed = result?.errors?.length ?? 0;
    return `${found} roles found, ${failed} pages failed`;
  }
  if (step.id === "linkedin" || step.id === "whatsapp") {
    if (step.status === "skipped")
      return step.id === "whatsapp" ? "WhatsApp digest is off" : "Skipped";
    return step.error ?? `${result?.stored ?? 0} chats read, nothing sent`;
  }
  if (step.status === "needs-review") return "Needs your review";
  if (step.status === "failed") return step.error ?? "This step failed";
  if (step.id === "fit") return `${result?.scored?.length ?? 0} roles scored`;
  if (step.id === "brief") return step.error ?? "Morning brief written";
  if (step.id === "drafts") return `${result?.queued?.length ?? 0} drafts queued, nothing sent`;
  return step.error ?? step.status;
}
