import type { DataCategory, ProviderId } from "@jobseeker/core";
import type { z } from "zod";

export interface CompletionRequest {
  system: string;
  user: string;
  model: string;
  dataCategories: DataCategory[];
}

export interface CompletionResult {
  text: string;
  provider: ProviderId;
  model: string;
}

export interface StructuredRequest<T> extends CompletionRequest {
  schema: z.ZodType<T>;
  schemaName: string;
}

export interface ModelProvider {
  id: ProviderId;
  complete(request: CompletionRequest): Promise<CompletionResult>;
  completeStructured<T>(request: StructuredRequest<T>): Promise<T>;
}

export function extractJson(text: string): unknown {
  const trimmed = text.trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    const start = trimmed.indexOf("{");
    const end = trimmed.lastIndexOf("}");
    if (start >= 0 && end > start) {
      return JSON.parse(trimmed.slice(start, end + 1));
    }
    throw new Error("Model did not return JSON");
  }
}
