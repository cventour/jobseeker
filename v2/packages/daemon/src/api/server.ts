import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import {
  ManualRoleSchema,
  OutboundRequestSchema,
  ProviderKeySchema,
  SettingsPatchSchema,
  assertSafeId,
} from "@jobseeker/core";
import { authorize, isLoopbackAddress } from "../auth.js";
import { importV07 } from "../import/v07.js";
import { logLine } from "../log.js";
import { providerAccount } from "../secrets/keychain.js";
import { seedSample } from "../seed/sample.js";
import { applySettingsPatch, loadSettings } from "../settings.js";
import { reviewCvFit } from "../workflows/cv-fit.js";
import { runMorningBrief } from "../workflows/morning-brief.js";
import { defaultConnectors } from "../connectors/types.js";
import { roleView, todayView } from "../views.js";
import type { Runtime } from "../runtime.js";
import { writePrivateFile } from "../paths.js";

export const DEFAULT_PORT = 47821;
export const DEFAULT_HOST = "127.0.0.1";

function send(
  res: http.ServerResponse,
  status: number,
  body: unknown,
  extra: Record<string, string> = {},
): void {
  const json = JSON.stringify(body);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    ...extra,
  });
  res.end(json);
}

async function readBody(req: http.IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 1_000_000) throw new Error("Body too large");
    chunks.push(chunk as Buffer);
  }
  if (chunks.length === 0) return {};
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

function originAllowed(req: http.IncomingMessage): boolean {
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    const url = new URL(origin);
    return (
      url.hostname === "127.0.0.1" ||
      url.hostname === "localhost" ||
      url.hostname === "tauri.localhost" ||
      url.protocol === "tauri:"
    );
  } catch {
    return false;
  }
}

function corsHeaders(req: http.IncomingMessage): Record<string, string> {
  const origin = req.headers.origin;
  if (!origin || !originAllowed(req)) return {};
  return {
    "access-control-allow-origin": origin,
    "access-control-allow-headers": "authorization, content-type",
    "access-control-allow-methods": "GET,POST,PUT,OPTIONS",
    "access-control-allow-credentials": "true",
    vary: "Origin",
  };
}

export function createApiServer(runtime: Runtime, uiDir?: string): http.Server {
  return http.createServer(async (req, res) => {
    try {
      const remote = req.socket.remoteAddress;
      if (!isLoopbackAddress(remote)) {
        send(res, 403, { error: "Loopback only" });
        return;
      }
      const cors = corsHeaders(req);
      if (!originAllowed(req)) {
        send(res, 403, { error: "Origin not allowed" }, cors);
        return;
      }
      if (req.method === "OPTIONS") {
        res.writeHead(204, cors);
        res.end();
        return;
      }

      const url = new URL(req.url ?? "/", "http://127.0.0.1");
      if (uiDir && req.method === "GET" && !url.pathname.startsWith("/v1/")) {
        serveUi(uiDir, url.pathname, res, runtime.token);
        return;
      }

      if (url.pathname === "/v1/health" && req.method === "GET") {
        if (!authorize(req, runtime.token)) {
          send(res, 401, { error: "Unauthorized" }, cors);
          return;
        }
        send(res, 200, { ok: true, edition: "community" }, cors);
        return;
      }

      if (!url.pathname.startsWith("/v1/")) {
        send(res, 404, { error: "Not found" }, cors);
        return;
      }
      if (!authorize(req, runtime.token)) {
        send(res, 401, { error: "Unauthorized" }, cors);
        return;
      }

      const result = await route(runtime, req, url);
      runtime.mirror();
      send(res, 200, result, cors);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Request failed";
      logLine("api error", { message });
      send(res, 400, { error: message }, corsHeaders(req));
    }
  });
}

async function route(runtime: Runtime, req: http.IncomingMessage, url: URL): Promise<unknown> {
  const { store, gate, registry } = runtime;
  const method = req.method ?? "GET";
  const parts = url.pathname.split("/").filter(Boolean);

  if (method === "GET" && url.pathname === "/v1/status") {
    return { ok: true, counts: store.counts(), home: runtime.paths.home };
  }
  if (method === "GET" && url.pathname === "/v1/today") return todayView(store);
  if (method === "GET" && url.pathname === "/v1/roles") {
    return store.listRoles({
      saved: url.searchParams.get("saved") === "1",
      remote: url.searchParams.get("remote") === "1",
      q: url.searchParams.get("q") ?? undefined,
    });
  }
  if (method === "GET" && parts[1] === "roles" && parts[2]) {
    const view = roleView(store, assertSafeId(parts[2], "role id"));
    if (!view) throw new Error("Role not found");
    return view;
  }
  if (method === "POST" && parts[1] === "roles" && parts[2] && parts[3] === "save") {
    const role = store.getRole(assertSafeId(parts[2]));
    if (!role) throw new Error("Role not found");
    return store.upsertRole({ ...role, saved: 1, status: "saved" });
  }
  if (method === "POST" && parts[1] === "roles" && parts[2] && parts[3] === "pass") {
    const role = store.getRole(assertSafeId(parts[2]));
    if (!role) throw new Error("Role not found");
    return store.upsertRole({ ...role, status: "dismissed" });
  }
  if (method === "POST" && parts[1] === "roles" && parts[2] && parts[3] === "review") {
    return reviewCvFit(store, registry, loadSettings(store), assertSafeId(parts[2]));
  }
  if (method === "GET" && url.pathname === "/v1/approvals") {
    return {
      pending: store.listApprovals().filter((a) => a.status === "pending" || a.status === "edited"),
      recent: store.listApprovals().filter((a) => a.status !== "pending" && a.status !== "edited"),
    };
  }
  if (method === "GET" && parts[1] === "approvals" && parts[2]) {
    const row = store.getApproval(assertSafeId(parts[2]));
    if (!row) throw new Error("Approval not found");
    return row;
  }
  if (method === "POST" && parts[1] === "approvals" && parts[2] && parts[3] === "approve") {
    return gate.approve(assertSafeId(parts[2]));
  }
  if (method === "POST" && parts[1] === "approvals" && parts[2] && parts[3] === "dismiss") {
    return gate.dismiss(assertSafeId(parts[2]));
  }
  if (method === "POST" && parts[1] === "approvals" && parts[2] && parts[3] === "edit") {
    const body = (await readBody(req)) as { body?: string; subject?: string };
    if (!body.body) throw new Error("body is required");
    return gate.edit(assertSafeId(parts[2]), body.body, body.subject);
  }
  if (method === "POST" && url.pathname === "/v1/outbound") {
    return gate.queue(OutboundRequestSchema.parse(await readBody(req)));
  }
  if (method === "POST" && parts[1] === "outbound" && parts[2] === "execute") {
    gate.execute(assertSafeId(parts[3] ?? "missing"));
  }
  if (method === "GET" && url.pathname === "/v1/pipeline") return store.listApplications();
  if (method === "GET" && url.pathname === "/v1/people") return store.listContacts();
  if (method === "GET" && url.pathname === "/v1/audit") return store.listAudit();
  if (method === "GET" && url.pathname === "/v1/search") {
    return store.search(url.searchParams.get("q") ?? "");
  }
  if (method === "GET" && url.pathname === "/v1/connectors") {
    return Promise.all(defaultConnectors().map((c) => c.status()));
  }
  if (method === "GET" && url.pathname === "/v1/settings") {
    const settings = loadSettings(store);
    const keys: Record<string, boolean> = {};
    for (const provider of ["anthropic", "openai", "openai-compatible", "lmstudio"] as const) {
      keys[provider] = Boolean(await runtime.secrets.get(providerAccount(provider)));
    }
    return { settings, keysPresent: keys, profile: store.getProfile() };
  }
  if (method === "PUT" && url.pathname === "/v1/settings") {
    return applySettingsPatch(store, SettingsPatchSchema.parse(await readBody(req)));
  }
  if (method === "PUT" && url.pathname === "/v1/settings/keys") {
    const parsed = ProviderKeySchema.parse(await readBody(req));
    await runtime.secrets.set(providerAccount(parsed.provider), parsed.apiKey);
    return { ok: true, provider: parsed.provider };
  }
  if (method === "POST" && url.pathname === "/v1/seed") {
    seedSample(store);
    return { ok: true, counts: store.counts() };
  }
  if (method === "POST" && url.pathname === "/v1/import/v07") {
    const body = (await readBody(req)) as { path?: string };
    if (!body.path) throw new Error("path is required");
    return importV07(store, path.resolve(body.path));
  }
  if (method === "POST" && url.pathname === "/v1/manual/role") {
    const parsed = ManualRoleSchema.parse(await readBody(req));
    const company = store.upsertCompany({ name: parsed.company });
    return store.upsertRole({
      company_id: company.id,
      company_name: parsed.company,
      title: parsed.title,
      location: parsed.location ?? null,
      job_url: parsed.jobUrl ?? null,
      source: parsed.source ?? "manual",
      description: parsed.description ?? null,
    });
  }
  if (method === "POST" && url.pathname === "/v1/run") {
    return runMorningBrief(store, registry, loadSettings(store));
  }
  if (method === "GET" && url.pathname === "/v1/mirror") {
    runtime.mirror();
    return { path: runtime.paths.mirrorDir };
  }
  throw new Error("Not found");
}

function serveUi(uiDir: string, pathname: string, res: http.ServerResponse, token: string): void {
  const safe = pathname === "/" ? "/index.html" : pathname;
  const file = path.normalize(path.join(uiDir, safe));
  if (!file.startsWith(path.normalize(uiDir))) {
    send(res, 403, { error: "Forbidden" });
    return;
  }
  const target = fs.existsSync(file) && fs.statSync(file).isFile() ? file : path.join(uiDir, "index.html");
  if (!fs.existsSync(target)) {
    send(res, 404, { error: "UI not built" });
    return;
  }
  const ext = path.extname(target);
  const headers: Record<string, string> = {
    "x-content-type-options": "nosniff",
  };
  if (path.basename(target) === "index.html") {
    headers["set-cookie"] = `js_session=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Strict`;
  }
  const types: Record<string, string> = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".ico": "image/x-icon",
  };
  res.writeHead(200, {
    ...headers,
    "content-type": types[ext] ?? "application/octet-stream",
    "content-security-policy":
      "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'",
  });
  fs.createReadStream(target).pipe(res);
}

export function startApi(
  runtime: Runtime,
  options?: { host?: string; port?: number; uiDir?: string },
): Promise<http.Server> {
  const host = options?.host ?? DEFAULT_HOST;
  const port = options?.port ?? Number(process.env.JOBSEEKER_V2_PORT ?? DEFAULT_PORT);
  if (host !== "127.0.0.1" && host !== "::1") {
    throw new Error("Daemon must bind to localhost");
  }
  const server = createApiServer(runtime, options?.uiDir);
  return new Promise((resolve, reject) => {
    server.listen(port, host, () => {
      writePrivateFile(
        runtime.paths.connectionFile,
        JSON.stringify({ host, port, tokenFile: runtime.paths.tokenFile }, null, 2),
      );
      logLine(`daemon listening on http://${host}:${port}`);
      resolve(server);
    });
    server.on("error", reject);
  });
}
