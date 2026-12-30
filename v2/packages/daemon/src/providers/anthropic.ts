import type {
  ModelProvider,
  CompletionRequest,
  CompletionResult,
  StructuredRequest,
} from "./types.js";
import { extractJson } from "./types.js";
import { postJson } from "./http.js";

export class AnthropicProvider implements ModelProvider {
  readonly id = "anthropic" as const;
  constructor(
    private readonly apiKey: string,
    private readonly baseUrl = "https://api.anthropic.com",
  ) {}

  async complete(request: CompletionRequest): Promise<CompletionResult> {
    const json = (await postJson(
      `${this.baseUrl.replace(/\/$/, "")}/v1/messages`,
      {
        "x-api-key": this.apiKey,
        "anthropic-version": "2023-06-01",
      },
      {
        model: request.model,
        max_tokens: 2000,
        system: request.system,
        messages: [{ role: "user", content: request.user }],
      },
    )) as { content?: Array<{ type: string; text?: string }> };
    const text = json.content?.find((part) => part.type === "text")?.text ?? "";
    return { text, provider: this.id, model: request.model };
  }

  async completeStructured<T>(request: StructuredRequest<T>): Promise<T> {
    const result = await this.complete({
      ...request,
      system: `${request.system}\n\nReturn only valid JSON for schema ${request.schemaName}. No markdown.`,
    });
    return request.schema.parse(extractJson(result.text));
  }
}
