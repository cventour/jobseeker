import { afterEach, describe, expect, it, vi } from "vitest";
import { CvFitResultSchema } from "@jobseeker/core";
import { AnthropicProvider } from "../src/providers/anthropic.js";
import { OpenAiCompatibleProvider } from "../src/providers/openai.js";

const fit = {
  matchPercent: 80,
  verdict: "Good fit",
  breakdown: [{ label: "Cloud", detail: "AWS", score: 80 }],
  strengths: ["Architecture"],
  gaps: ["Certification"],
  recommendedCv: "Security CV",
  recommendedCvReason: "Closest match",
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("HTTP provider adapters", () => {
  it("parses a successful Anthropic structured response", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        json: async () => ({ content: [{ type: "text", text: JSON.stringify(fit) }] }),
      })),
    );
    const provider = new AnthropicProvider("test-key");
    const result = await provider.completeStructured({
      system: "score",
      user: "role",
      model: "claude",
      dataCategories: ["cv"],
      schema: CvFitResultSchema,
      schemaName: "cvFit",
    });
    expect(result.matchPercent).toBe(80);
  });

  it("fails on Anthropic HTTP errors", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: false,
        status: 401,
        json: async () => ({}),
      })),
    );
    const provider = new AnthropicProvider("bad-key");
    await expect(
      provider.complete({
        system: "s",
        user: "u",
        model: "claude",
        dataCategories: ["cv"],
      }),
    ).rejects.toThrow(/401/);
  });

  it("fails when OpenAI-compatible output is not valid JSON", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        json: async () => ({ choices: [{ message: { content: "not-json" } }] }),
      })),
    );
    const provider = new OpenAiCompatibleProvider("ollama", "http://127.0.0.1:11434/v1");
    await expect(
      provider.completeStructured({
        system: "s",
        user: "u",
        model: "llama",
        dataCategories: ["role"],
        schema: CvFitResultSchema,
        schemaName: "cvFit",
      }),
    ).rejects.toThrow();
  });

  it("fails when structured output does not match the schema", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        json: async () => ({
          choices: [{ message: { content: JSON.stringify({ matchPercent: 200 }) } }],
        }),
      })),
    );
    const provider = new OpenAiCompatibleProvider("openai", "https://api.openai.com/v1", "k");
    await expect(
      provider.completeStructured({
        system: "s",
        user: "u",
        model: "gpt",
        dataCategories: ["role"],
        schema: CvFitResultSchema,
        schemaName: "cvFit",
      }),
    ).rejects.toThrow();
  });
});
