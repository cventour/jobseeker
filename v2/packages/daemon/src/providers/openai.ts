import type { ProviderId } from "@jobseeker/core";
import type { ModelProvider, CompletionRequest, CompletionResult, StructuredRequest } from "./types.js";
import { extractJson } from "./types.js";
import { postJson } from "./http.js";

export class OpenAiCompatibleProvider implements ModelProvider {
  constructor(
    readonly id: ProviderId,
    private readonly baseUrl: string,
    private readonly apiKey?: string,
  ) {}

  async complete(request: CompletionRequest): Promise<CompletionResult> {
    const headers: Record<string, string> = {};
    if (this.apiKey) headers.authorization = `Bearer ${this.apiKey}`;
    const json = (await postJson(
      `${this.baseUrl.replace(/\/$/, "")}/chat/completions`,
      headers,
      {
        model: request.model,
        temperature: 0.2,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: request.system },
          { role: "user", content: request.user },
        ],
      },
    )) as { choices?: Array<{ message?: { content?: string } }> };
    const text = json.choices?.[0]?.message?.content ?? "";
    return { text, provider: this.id, model: request.model };
  }

  async completeStructured<T>(request: StructuredRequest<T>): Promise<T> {
    const result = await this.complete({
      ...request,
      system: `${request.system}\n\nReturn only valid JSON for schema ${request.schemaName}.`,
    });
    return request.schema.parse(extractJson(result.text));
  }
}

export class OpenAiProvider extends OpenAiCompatibleProvider {
  constructor(apiKey: string, baseUrl = "https://api.openai.com/v1") {
    super("openai", baseUrl, apiKey);
  }
}
