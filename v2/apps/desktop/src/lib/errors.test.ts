import { describe, expect, it } from "vitest";
import { errorMessage } from "./errors";

describe("invoke error messages", () => {
  it("shows a daemon string from Tauri invoke", () => {
    expect(
      errorMessage(
        "claude-sonnet-4 isn't an OpenAI model. Pick an OpenAI model.",
        "Could not save settings",
      ),
    ).toBe("claude-sonnet-4 isn't an OpenAI model. Pick an OpenAI model.");
  });

  it("shows an Error message", () => {
    expect(errorMessage(new Error("Could not store the key in Windows Credential Manager."))).toBe(
      "Could not store the key in Windows Credential Manager.",
    );
  });

  it("shows a message field from an invoke object", () => {
    expect(
      errorMessage({ message: "claude-sonnet-4 isn't an OpenAI model. Pick an OpenAI model." }),
    ).toBe("claude-sonnet-4 isn't an OpenAI model. Pick an OpenAI model.");
  });
});
