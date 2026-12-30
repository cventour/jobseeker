import type { SecretStore } from "../secrets/keychain.js";
import { refreshGoogleToken, type GoogleTokens } from "./google-oauth.js";

export function oauthAccount(connector: "gmail" | "calendar"): string {
  return `oauth:${connector}`;
}

export async function readTokens(
  secrets: SecretStore,
  connector: "gmail" | "calendar",
): Promise<GoogleTokens | null> {
  const raw = await secrets.get(oauthAccount(connector));
  if (!raw) return null;
  try {
    return JSON.parse(raw) as GoogleTokens;
  } catch {
    return null;
  }
}

export async function writeTokens(
  secrets: SecretStore,
  connector: "gmail" | "calendar",
  tokens: GoogleTokens,
): Promise<void> {
  await secrets.set(oauthAccount(connector), JSON.stringify(tokens));
}

export async function accessTokenFor(
  secrets: SecretStore,
  connector: "gmail" | "calendar",
  clientId: string,
  clientSecret: string | undefined,
  fetchImpl: typeof fetch,
): Promise<string> {
  const current = await readTokens(secrets, connector);
  if (!current) throw new Error(`${connector} is not connected`);
  if (current.expiry > Date.now() + 30_000) return current.accessToken;
  const secret = clientSecret ?? (await secrets.get("oauth:google-client-secret")) ?? undefined;
  const refreshed = await refreshGoogleToken(
    {
      clientId,
      clientSecret: secret,
      refreshToken: current.refreshToken,
      scope: current.scope,
    },
    fetchImpl,
  );
  await writeTokens(secrets, connector, refreshed);
  return refreshed.accessToken;
}

export async function googleGet(
  url: string,
  accessToken: string,
  fetchImpl: typeof fetch,
): Promise<unknown> {
  const parsed = new URL(url);
  if (parsed.protocol !== "https:" || !parsed.hostname.endsWith(".googleapis.com")) {
    throw new Error("Google API calls must use an https googleapis.com host");
  }
  const response = await fetchImpl(url, {
    headers: { authorization: `Bearer ${accessToken}` },
  });
  const json = (await response.json()) as { error?: { message?: string } };
  if (!response.ok) {
    const error = new Error(
      json.error?.message || `Google API request failed (${response.status})`,
    );
    (error as Error & { status?: number }).status = response.status;
    throw error;
  }
  return json;
}

export function googleErrorStatus(error: unknown): number | undefined {
  if (error && typeof error === "object" && "status" in error) {
    const status = (error as { status?: unknown }).status;
    return typeof status === "number" ? status : undefined;
  }
  return undefined;
}
