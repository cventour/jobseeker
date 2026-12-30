import crypto from "node:crypto";
import http from "node:http";

export const GMAIL_SCOPE = "https://www.googleapis.com/auth/gmail.readonly";
export const CALENDAR_SCOPE = "https://www.googleapis.com/auth/calendar.readonly";
export const GOOGLE_AUTH_HOST = "accounts.google.com";
export const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";

export interface GoogleTokens {
  accessToken: string;
  refreshToken: string;
  expiry: number;
  scope: string;
  tokenType: string;
}

export interface PkcePair {
  verifier: string;
  challenge: string;
}

export function base64Url(buffer: Buffer): string {
  return buffer.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export function createPkce(): PkcePair {
  const verifier = base64Url(crypto.randomBytes(32));
  const challenge = base64Url(crypto.createHash("sha256").update(verifier).digest());
  return { verifier, challenge };
}

export function googleAuthUrl(input: {
  clientId: string;
  redirectUri: string;
  scope: string;
  state: string;
  challenge: string;
}): string {
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.searchParams.set("client_id", input.clientId);
  url.searchParams.set("redirect_uri", input.redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", input.scope);
  url.searchParams.set("state", input.state);
  url.searchParams.set("code_challenge", input.challenge);
  url.searchParams.set("code_challenge_method", "S256");
  url.searchParams.set("access_type", "offline");
  url.searchParams.set("prompt", "consent");
  return url.toString();
}

export function assertReadOnlyScope(scope: string): void {
  const parts = scope.split(/\s+/).filter(Boolean);
  const allowed = new Set([GMAIL_SCOPE, CALENDAR_SCOPE]);
  if (parts.length === 0 || parts.some((part) => !allowed.has(part))) {
    throw new Error("Google connectors may request read-only Gmail or Calendar scopes only");
  }
}

export async function exchangeGoogleCode(
  input: {
    clientId: string;
    clientSecret?: string;
    code: string;
    redirectUri: string;
    verifier: string;
  },
  fetchImpl: typeof fetch = fetch,
): Promise<GoogleTokens> {
  const body = new URLSearchParams({
    client_id: input.clientId,
    code: input.code,
    code_verifier: input.verifier,
    grant_type: "authorization_code",
    redirect_uri: input.redirectUri,
  });
  if (input.clientSecret) body.set("client_secret", input.clientSecret);
  const response = await fetchImpl(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body,
  });
  const json = (await response.json()) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    scope?: string;
    token_type?: string;
    error?: string;
  };
  if (!response.ok || !json.access_token || !json.refresh_token) {
    throw new Error(json.error || "Google token exchange failed");
  }
  assertReadOnlyScope(json.scope ?? "");
  return {
    accessToken: json.access_token,
    refreshToken: json.refresh_token,
    expiry: Date.now() + (json.expires_in ?? 3600) * 1000,
    scope: json.scope ?? "",
    tokenType: json.token_type ?? "Bearer",
  };
}

export async function refreshGoogleToken(
  input: { clientId: string; clientSecret?: string; refreshToken: string; scope: string },
  fetchImpl: typeof fetch = fetch,
): Promise<GoogleTokens> {
  const body = new URLSearchParams({
    client_id: input.clientId,
    refresh_token: input.refreshToken,
    grant_type: "refresh_token",
  });
  if (input.clientSecret) body.set("client_secret", input.clientSecret);
  const response = await fetchImpl(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body,
  });
  const json = (await response.json()) as {
    access_token?: string;
    expires_in?: number;
    scope?: string;
    token_type?: string;
    error?: string;
  };
  if (!response.ok || !json.access_token) {
    throw new Error(json.error || "Google token refresh failed");
  }
  return {
    accessToken: json.access_token,
    refreshToken: input.refreshToken,
    expiry: Date.now() + (json.expires_in ?? 3600) * 1000,
    scope: json.scope ?? input.scope,
    tokenType: json.token_type ?? "Bearer",
  };
}

export interface LoopbackSession {
  redirectUri: string;
  state: string;
  close: () => void;
  waitForCode: () => Promise<string>;
}

export function startLoopback(timeoutMs = 5 * 60 * 1000): Promise<LoopbackSession> {
  const state = base64Url(crypto.randomBytes(16));
  return new Promise((resolve, reject) => {
    let settle: ((code: string) => void) | undefined;
    let fail: ((error: Error) => void) | undefined;
    const codePromise = new Promise<string>((res, rej) => {
      settle = res;
      fail = rej;
    });
    const server = http.createServer((req, res) => {
      const url = new URL(req.url ?? "/", "http://127.0.0.1");
      if (url.pathname !== "/oauth/callback") {
        res.writeHead(404);
        res.end("Not found");
        return;
      }
      const returnedState = url.searchParams.get("state") ?? "";
      const code = url.searchParams.get("code") ?? "";
      const error = url.searchParams.get("error");
      if (returnedState !== state) {
        res.writeHead(400, { "content-type": "text/plain; charset=utf-8" });
        res.end("Google sign-in state did not match.");
        return;
      }
      if (error || !code) {
        res.writeHead(400, { "content-type": "text/plain; charset=utf-8" });
        res.end("Google sign-in did not complete.");
        fail?.(new Error(error || "OAuth code missing"));
        return;
      }
      res.writeHead(200, { "content-type": "text/plain; charset=utf-8" });
      res.end("You can close this tab and return to JobSeeker.");
      settle?.(code);
    });
    const timer = setTimeout(() => {
      fail?.(new Error("Google sign-in timed out"));
      server.close();
    }, timeoutMs);
    timer.unref();
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        clearTimeout(timer);
        reject(new Error("Could not start the OAuth loopback listener"));
        return;
      }
      resolve({
        redirectUri: `http://127.0.0.1:${address.port}/oauth/callback`,
        state,
        close: () => {
          clearTimeout(timer);
          fail?.(new Error("Google sign-in was replaced"));
          server.close();
        },
        waitForCode: () => codePromise,
      });
    });
    server.on("error", reject);
  });
}

export async function revokeGoogleToken(
  token: string,
  fetchImpl: typeof fetch = fetch,
): Promise<void> {
  const url = new URL("https://oauth2.googleapis.com/revoke");
  url.searchParams.set("token", token);
  await fetchImpl(url, { method: "POST" });
}
