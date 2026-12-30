import type { SecretStore } from "../secrets/keychain.js";
import {
  CALENDAR_SCOPE,
  GMAIL_SCOPE,
  createPkce,
  exchangeGoogleCode,
  googleAuthUrl,
  revokeGoogleToken,
  startLoopback,
  type LoopbackSession,
} from "./google-oauth.js";
import { oauthAccount, readTokens, writeTokens } from "./google-session.js";

const pending = new Map<
  string,
  { status: "waiting" | "connected" | "error"; error?: string; authUrl: string }
>();
const inflight = new Map<string, LoopbackSession>();

export const GOOGLE_CLIENT_SECRET_ACCOUNT = "oauth:google-client-secret";

export function connectorScope(id: "gmail" | "calendar"): string {
  return id === "gmail" ? GMAIL_SCOPE : CALENDAR_SCOPE;
}

export async function beginGoogleConnect(input: {
  connector: "gmail" | "calendar";
  clientId: string;
  secrets: SecretStore;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}): Promise<{ authUrl: string }> {
  if (!input.clientId.trim()) {
    throw new Error("Set your Google OAuth client id before connecting");
  }
  const previous = inflight.get(input.connector);
  const loopback = await startLoopback(input.timeoutMs);
  inflight.set(input.connector, loopback);
  previous?.close();
  const pkce = createPkce();
  const authUrl = googleAuthUrl({
    clientId: input.clientId.trim(),
    redirectUri: loopback.redirectUri,
    scope: connectorScope(input.connector),
    state: loopback.state,
    challenge: pkce.challenge,
  });
  pending.set(input.connector, { status: "waiting", authUrl });
  const clientSecret = (await input.secrets.get(GOOGLE_CLIENT_SECRET_ACCOUNT)) ?? undefined;
  void loopback
    .waitForCode()
    .then(async (code) => {
      const tokens = await exchangeGoogleCode(
        {
          clientId: input.clientId.trim(),
          clientSecret,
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
      if (inflight.get(input.connector) !== loopback) return;
      pending.set(input.connector, {
        status: "error",
        authUrl,
        error: error instanceof Error ? error.message : "Google sign-in failed",
      });
    })
    .finally(() => {
      if (inflight.get(input.connector) === loopback) inflight.delete(input.connector);
      loopback.close();
    });
  return { authUrl };
}

export function googleConnectStatus(connector: "gmail" | "calendar") {
  return pending.get(connector) ?? { status: "idle" as const };
}

export async function disconnectGoogle(
  secrets: SecretStore,
  connector: "gmail" | "calendar",
  fetchImpl: typeof fetch = fetch,
): Promise<void> {
  const tokens = await readTokens(secrets, connector);
  if (tokens?.refreshToken) {
    try {
      await revokeGoogleToken(tokens.refreshToken, fetchImpl);
    } catch {
      // Best effort. Local tokens are still deleted.
    }
  }
  await secrets.delete(oauthAccount(connector));
  inflight.get(connector)?.close();
  inflight.delete(connector);
  pending.delete(connector);
}
