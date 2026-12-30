import type { SecretStore } from "../secrets/keychain.js";
import {
  CALENDAR_SCOPE,
  GMAIL_SCOPE,
  exchangeGoogleCode,
  googleAuthUrl,
  startLoopback,
  createPkce,
} from "./google-oauth.js";
import { oauthAccount, writeTokens } from "./google-session.js";

const pending = new Map<
  string,
  { status: "waiting" | "connected" | "error"; error?: string; authUrl: string }
>();

export function connectorScope(id: "gmail" | "calendar"): string {
  return id === "gmail" ? GMAIL_SCOPE : CALENDAR_SCOPE;
}

export async function beginGoogleConnect(input: {
  connector: "gmail" | "calendar";
  clientId: string;
  clientSecret?: string;
  secrets: SecretStore;
  fetchImpl?: typeof fetch;
}): Promise<{ authUrl: string }> {
  if (!input.clientId.trim()) {
    throw new Error("Set your Google OAuth client id before connecting");
  }
  const loopback = await startLoopback();
  const pkce = createPkce();
  const authUrl = googleAuthUrl({
    clientId: input.clientId.trim(),
    redirectUri: loopback.redirectUri,
    scope: connectorScope(input.connector),
    state: loopback.state,
    challenge: pkce.challenge,
  });
  pending.set(input.connector, { status: "waiting", authUrl });
  void loopback
    .waitForCode()
    .then(async (code) => {
      const tokens = await exchangeGoogleCode(
        {
          clientId: input.clientId.trim(),
          clientSecret: input.clientSecret,
          code,
          redirectUri: loopback.redirectUri,
          verifier: pkce.verifier,
        },
        input.fetchImpl,
      );
      await writeTokens(input.secrets, input.connector, tokens);
      pending.set(input.connector, { status: "connected", authUrl });
    })
    .catch((error: unknown) => {
      pending.set(input.connector, {
        status: "error",
        authUrl,
        error: error instanceof Error ? error.message : "Google sign-in failed",
      });
    })
    .finally(() => loopback.close());
  return { authUrl };
}

export function googleConnectStatus(connector: "gmail" | "calendar") {
  return pending.get(connector) ?? { status: "idle" as const };
}

export async function disconnectGoogle(
  secrets: SecretStore,
  connector: "gmail" | "calendar",
): Promise<void> {
  await secrets.delete(oauthAccount(connector));
  pending.delete(connector);
}
