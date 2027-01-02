import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import {
  ApprovalEditSchema,
  ImportPathSchema,
  ManualRoleSchema,
  OutboundRequestSchema,
  ProfilePatchSchema,
  ProviderKeySchema,
  SettingsPatchSchema,
  assertSafeId,
} from "@jobseeker/core";
import { ZodError } from "zod";
import {
  authorize,
  createSession,
  daemonProof,
  extractBearer,
  hostAllowed,
  isLoopbackAddress,
  originAllowed,
  timingSafeEqualString,
} from "../auth.js";
import { importV07 } from "../import/v07.js";
import { HttpError, badRequest, conflict, notFound } from "../http-error.js";
import { logLine } from "../log.js";
import { providerAccount } from "../secrets/keychain.js";
import { seedSample, storeIsEmpty } from "../seed/sample.js";
import { isCalendarDate, tomorrowYmd, zonedYmd } from "../dates.js";
import {
  acknowledgeRedaction,
  applySettingsPatch,
  loadSettings,
  modelMatchesProvider,
  modelProviderMismatchMessage,
} from "../settings.js";
import { GOOGLE_CLIENT_SECRET_ACCOUNT } from "../connectors/connect.js";
import { reviewCvFit } from "../workflows/cv-fit.js";
import { continueDailyRun, retryDailyStep, runDaily } from "../workflows/daily-run.js";
import { startDailySchedule } from "../workflows/schedule.js";
import {
  beginGoogleConnect,
  disconnectGoogle,
  googleConnectStatus,
} from "../connectors/connect.js";
import { defaultConnectors } from "../connectors/types.js";
import {
  REDACTION_NOTICE,
  allowRedactionOnce,
  cloudProvidersInUse,
} from "../providers/cloud-redact.js";
import { buildRedactionPreview } from "../providers/preview.js";
import { assertPublicHttpsUrl } from "../browser/hosts.js";
import { inspectV07 } from "../import/inspect.js";
import { roleView, todayView } from "../views.js";
import {
  attachUnmatchedThread,
  mergeContacts,
  mergeSuggestions,
  openMerges,
  peopleView,
  undoMerge,
  unmatchedThreads,
} from "../people.js";
import type { Runtime } from "../runtime.js";
import { writePrivateFile } from "../paths.js";

export const DEFAULT_PORT = 47821;
export const DEFAULT_HOST = "127.0.0.1";

export interface ApiOptions {
  host?: string;
  port?: number;
  uiDir?: string;
  devUi?: boolean;
}

function send(
  res: http.ServerResponse,
  status: number,
  body: unknown,
  extra: Record<string, string> = {},
): void {
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    ...extra,
  });
  res.end(JSON.stringify(body));
}

async function readBody(req: http.IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 1_000_000) throw badRequest("Body too large");
    chunks.push(chunk as Buffer);
  }
  if (chunks.length === 0) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw badRequest("Request body must be JSON");
  }
}

function corsHeaders(req: http.IncomingMessage): Record<string, string> {
  const origin = req.headers.origin;
  if (!origin || !originAllowed(origin, req.headers.host)) return {};
  return {
    "access-control-allow-origin": origin,
    "access-control-allow-headers": "authorization, content-type",
    "access-control-allow-methods": "GET,POST,PUT,OPTIONS",
    vary: "Origin",
  };
}

function dropBriefItem(store: Runtime["store"], relatedId: string): void {
  const raw = store.getSetting("lastBrief");
  if (!raw) return;
  try {
    const brief = JSON.parse(raw) as {
      needsYou?: Array<{ relatedId?: string; title?: string }>;
      comingUp?: Array<{ title?: string }>;
    };
    const removed = (brief.needsYou ?? []).filter((item) => item.relatedId === relatedId);
    const removedTitles = new Set(removed.map((item) => item.title).filter(Boolean));
    brief.needsYou = (brief.needsYou ?? []).filter((item) => item.relatedId !== relatedId);
    brief.comingUp = (brief.comingUp ?? []).filter((item) => !removedTitles.has(item.title));
    store.setSetting("lastBrief", JSON.stringify(brief));
  } catch {
    // A corrupt brief is left alone; the next run replaces it.
  }
}

function publicError(error: unknown): { status: number; message: string } {
  if (error instanceof HttpError) return { status: error.status, message: error.message };
  if (error instanceof ZodError) {
    return { status: 400, message: error.issues[0]?.message ?? "Invalid request" };
  }
  if (error instanceof Error) {
    if (
      /Invalid |not found|required|must |only |disabled|Local-only|empty database|http or https|keychain|Credential Manager|plaintext|JOBSEEKER_KEY/i.test(
        error.message,
      )
    ) {
      const status = /not found/i.test(error.message)
        ? 404
        : /keychain|Credential Manager|plaintext|JOBSEEKER_KEY/i.test(error.message)
          ? 503
          : 400;
      return { status, message: error.message };
    }
  }
  return { status: 500, message: "Request failed" };
}

export function createApiServer(runtime: Runtime, options: ApiOptions = {}): http.Server {
  const port = options.port ?? DEFAULT_PORT;
  const devUi = Boolean(options.devUi && options.uiDir);
  return http.createServer(async (req, res) => {
    const cors = corsHeaders(req);
    try {
      if (!isLoopbackAddress(req.socket.remoteAddress)) {
        send(res, 403, { error: "Loopback only" });
        return;
      }
      const boundPort = req.socket.localPort ?? port;
      if (!hostAllowed(req, boundPort)) {
        send(res, 403, { error: "Host not allowed" });
        return;
      }
      if (!originAllowed(req.headers.origin, req.headers.host)) {
        send(res, 403, { error: "Origin not allowed" });
        return;
      }
      if (req.method === "OPTIONS") {
        res.writeHead(204, cors);
        res.end();
        return;
      }

      const url = new URL(req.url ?? "/", "http://127.0.0.1");
      if (devUi && req.method === "GET" && !url.pathname.startsWith("/v1/")) {
        serveUi(options.uiDir!, url.pathname, res);
        return;
      }

      if (url.pathname === "/v1/identify" && req.method === "GET") {
        const nonce = url.searchParams.get("nonce") ?? "";
        if (!/^[a-f0-9]{16,128}$/i.test(nonce)) {
          send(res, 400, { error: "Invalid nonce" }, cors);
          return;
        }
        send(res, 200, { proof: daemonProof(runtime.token, nonce) }, cors);
        return;
      }

      if (url.pathname === "/v1/session" && req.method === "POST") {
        const presented = extractBearer(req);
        if (!presented || !timingSafeEqualString(presented, runtime.token)) {
          send(res, 401, { error: "Unauthorized" }, cors);
          return;
        }
        const session = createSession();
        send(
          res,
          200,
          { ok: true },
          {
            ...cors,
            "set-cookie": `js_session=${session}; Path=/; HttpOnly; SameSite=Strict`,
          },
        );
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

      const mutating = req.method !== "GET";
      const result = await route(runtime, req, url);
      if (mutating) runtime.mirror();
      send(res, 200, result, cors);
    } catch (error) {
      const mapped = publicError(error);
      if (mapped.status >= 500) logLine("api error", { message: mapped.message });
      send(res, mapped.status, { error: mapped.message }, cors);
    }
  });
}

async function route(runtime: Runtime, req: http.IncomingMessage, url: URL): Promise<unknown> {
  const { store, gate, registry } = runtime;
  const method = req.method ?? "GET";
  const parts = url.pathname.split("/").filter(Boolean);

  if (method === "GET" && url.pathname === "/v1/health") return { ok: true, edition: "community" };
  if (method === "GET" && url.pathname === "/v1/browser") {
    const { systemBrowser } = await import("../browser/sweep.js");
    const lastSweep = store.getSetting("lastSweep");
    return {
      ...systemBrowser(),
      profilePath: runtime.paths.browserProfileDir,
      lastSweep: lastSweep ? JSON.parse(lastSweep) : null,
      boards: [
        {
          id: "linkedin",
          label: "LinkedIn",
          signedIn: null,
          detail: "Sign-in is checked when a sweep opens the profile.",
        },
        {
          id: "careers",
          label: "Careers pages",
          signedIn: null,
          detail: "Careers pages use the same profile.",
        },
      ],
    };
  }
  if (method === "POST" && url.pathname === "/v1/browser/open") {
    const { openSignInProfile } = await import("../browser/profile-session.js");
    return openSignInProfile(runtime.paths.browserProfileDir);
  }
  if (method === "POST" && url.pathname === "/v1/browser/google") {
    const { openSignInProfile } = await import("../browser/profile-session.js");
    const { GOOGLE_BROWSER_URLS } = await import("../channels/google-browser.js");
    return openSignInProfile(runtime.paths.browserProfileDir, GOOGLE_BROWSER_URLS.gmail);
  }
  if (method === "GET" && url.pathname === "/v1/status") {
    return {
      ok: true,
      counts: store.counts(),
      empty: storeIsEmpty(store),
      onboardingComplete:
        process.env.JOBSEEKER_MEASURE_STARTUP === "1" ||
        loadSettings(store).onboardingComplete ||
        !storeIsEmpty(store),
      home: runtime.paths.home,
      secretsBackend: runtime.secrets.backend,
    };
  }
  if (method === "GET" && url.pathname === "/v1/today") return todayView(store);
  if (method === "GET" && url.pathname === "/v1/roles") {
    return store.listRoles({
      saved: url.searchParams.get("saved") === "1",
      remote: url.searchParams.get("remote") === "1",
      q: url.searchParams.get("q") ?? undefined,
    });
  }
  if (method === "GET" && parts[1] === "roles" && parts[2] && !parts[3]) {
    const view = roleView(store, assertSafeId(parts[2], "role id"));
    if (!view) throw notFound("Role not found");
    return view;
  }
  if (method === "POST" && parts[1] === "roles" && parts[2] && parts[3] === "save") {
    const role = store.getRole(assertSafeId(parts[2]));
    if (!role) throw notFound("Role not found");
    return store.upsertRole({ ...role, saved: 1, status: "saved" });
  }
  if (method === "POST" && parts[1] === "roles" && parts[2] && parts[3] === "pass") {
    const role = store.getRole(assertSafeId(parts[2]));
    if (!role) throw notFound("Role not found");
    const updated = store.upsertRole({ ...role, status: "dismissed" });
    dropBriefItem(store, role.id);
    return updated;
  }
  if (method === "POST" && parts[1] === "roles" && parts[2] && parts[3] === "review") {
    return reviewCvFit(store, registry, loadSettings(store), assertSafeId(parts[2]));
  }
  if (method === "POST" && parts[1] === "roles" && parts[2] && parts[3] === "draft") {
    const role = store.getRole(assertSafeId(parts[2]));
    if (!role) throw notFound("Role not found");
    const existing = store.findPendingApproval(role.id, "apply");
    if (existing) return { approval: existing, created: false };
    const approval = gate.queue({
      kind: "apply",
      channel: "careers",
      recipient: role.company_name,
      subject: role.title,
      body: `Draft application for ${role.title} at ${role.company_name}.`,
      relatedId: role.id,
      summary: `Job application · ${role.company_name} · ${role.title}`,
    });
    return { approval, created: true };
  }
  if (method === "GET" && url.pathname === "/v1/approvals") {
    return {
      pending: store.listApprovals().filter((a) => a.status === "pending" || a.status === "edited"),
      recent: store.listApprovals().filter((a) => a.status !== "pending" && a.status !== "edited"),
    };
  }
  if (method === "GET" && parts[1] === "approvals" && parts[2] && !parts[3]) {
    const row = store.getApproval(assertSafeId(parts[2]));
    if (!row) throw notFound("Approval not found");
    return row;
  }
  if (method === "POST" && parts[1] === "approvals" && parts[2] && parts[3] === "approve") {
    return gate.approve(assertSafeId(parts[2]));
  }
  if (method === "POST" && parts[1] === "approvals" && parts[2] && parts[3] === "dismiss") {
    return gate.dismiss(assertSafeId(parts[2]));
  }
  if (method === "POST" && parts[1] === "approvals" && parts[2] && parts[3] === "edit") {
    const parsed = ApprovalEditSchema.parse(await readBody(req));
    return gate.edit(assertSafeId(parts[2]), parsed.body, parsed.subject);
  }
  if (method === "POST" && url.pathname === "/v1/outbound") {
    return gate.queue(OutboundRequestSchema.parse(await readBody(req)));
  }
  if (method === "POST" && parts[1] === "outbound" && parts[2] === "execute") {
    gate.execute(assertSafeId(parts[3] ?? "missing"));
  }
  if (method === "POST" && parts[1] === "tasks" && parts[2] && parts[3] === "snooze") {
    const id = assertSafeId(parts[2]);
    const approval = store.getApproval(id);
    const linked = approval?.related_id ?? id;
    const task =
      store.getTask(id) ??
      store.getTask(linked) ??
      store
        .listTasks()
        .find(
          (row) => (row.related_id === id || row.related_id === linked) && row.status === "open",
        );
    if (!task) throw notFound("Task not found");
    const body = await readBody(req);
    if (body === null || typeof body !== "object" || Array.isArray(body)) {
      throw badRequest("Snooze body must be a JSON object");
    }
    const untilValue = (body as { until?: unknown }).until;
    if (untilValue !== undefined && typeof untilValue !== "string") {
      throw badRequest("Snooze date must be a YYYY-MM-DD string");
    }
    const settings = loadSettings(store);
    const until =
      typeof untilValue === "string" && untilValue.trim()
        ? untilValue.trim()
        : untilValue === undefined
          ? tomorrowYmd(settings.timezone)
          : "";
    if (!until) throw badRequest("Snooze date must be a real YYYY-MM-DD date");
    if (!isCalendarDate(until)) throw badRequest("Snooze date must be a real YYYY-MM-DD date");
    if (until <= zonedYmd(settings.timezone)) {
      throw badRequest("Snooze date must be after today");
    }
    return store.upsertTask({ ...task, status: "snoozed", snoozed_until: until });
  }
  if (method === "POST" && parts[1] === "tasks" && parts[2] && parts[3] === "unsnooze") {
    const task = store.getTask(assertSafeId(parts[2]));
    if (!task) throw notFound("Task not found");
    if (task.status !== "snoozed") throw badRequest("Task is not snoozed");
    return store.upsertTask({ ...task, status: "open", snoozed_until: null });
  }
  if (method === "GET" && url.pathname === "/v1/pipeline") return store.listApplications();
  if (method === "GET" && url.pathname === "/v1/people") {
    return {
      people: peopleView(store),
      suggestions: mergeSuggestions(store),
      merges: openMerges(store),
      unmatched: unmatchedThreads(store),
    };
  }
  if (method === "POST" && url.pathname === "/v1/people/unmatched/attach") {
    const body = (await readBody(req)) as { conversationId?: unknown; contactId?: unknown };
    if (typeof body.conversationId !== "string" || typeof body.contactId !== "string") {
      throw badRequest("Attach needs a thread and a person");
    }
    try {
      return attachUnmatchedThread(store, body.conversationId, body.contactId);
    } catch (error) {
      throw badRequest(error instanceof Error ? error.message : "Could not attach the thread");
    }
  }
  if (method === "POST" && url.pathname === "/v1/people/merge") {
    const body = (await readBody(req)) as { leftId?: unknown; rightId?: unknown };
    if (typeof body.leftId !== "string" || typeof body.rightId !== "string") {
      throw badRequest("Merge needs two contact ids");
    }
    try {
      return mergeContacts(store, body.leftId, body.rightId);
    } catch (error) {
      throw badRequest(error instanceof Error ? error.message : "Could not merge contacts");
    }
  }
  if (method === "POST" && parts[1] === "people" && parts[2] === "merge" && parts[4] === "undo") {
    try {
      undoMerge(store, parts[3] ?? "");
      return { ok: true };
    } catch (error) {
      throw badRequest(error instanceof Error ? error.message : "Could not undo the merge");
    }
  }
  if (method === "GET" && url.pathname === "/v1/cvs") {
    return {
      variants: store.listCvVariants(),
      defaults: loadSettings(store).cvDefaults,
      reviews: store
        .listRoles()
        .filter((role) => role.cv_reason)
        .slice(0, 10)
        .map((role) => ({
          roleId: role.id,
          title: role.title,
          company: role.company_name,
          cvId: role.cv_id,
          reason: role.cv_reason,
        })),
    };
  }
  if (method === "POST" && url.pathname === "/v1/cvs") {
    const body = (await readBody(req)) as {
      id?: unknown;
      name?: unknown;
      text?: unknown;
      roleType?: unknown;
      fallback?: unknown;
    };
    if (typeof body.name !== "string" || typeof body.text !== "string" || !body.name.trim()) {
      throw badRequest("A CV needs a name and text");
    }
    const saved = store.upsertCvVariant({
      id: typeof body.id === "string" ? body.id : undefined,
      name: body.name.trim(),
      text: body.text,
      roleType: typeof body.roleType === "string" ? body.roleType : null,
      fallback: body.fallback === true,
    }) as { id: string; role_type: string | null };
    if (saved.role_type?.trim()) {
      const settings = loadSettings(store);
      applySettingsPatch(store, {
        cvDefaults: { ...settings.cvDefaults, [saved.role_type.trim()]: saved.id },
      });
    }
    return saved;
  }
  if (method === "POST" && parts[1] === "roles" && parts[3] === "cv") {
    const role = store.getRole(parts[2] ?? "");
    if (!role) throw notFound("Role not found");
    const body = (await readBody(req)) as { cvId?: unknown };
    if (typeof body.cvId !== "string") throw badRequest("Choose a CV");
    if (!store.listCvVariants().some((variant) => variant.id === body.cvId)) {
      throw notFound("CV not found");
    }
    return store.upsertRole({
      ...role,
      cv_id: body.cvId,
      cv_reason: "Chosen for this role",
    });
  }
  if (method === "GET" && url.pathname === "/v1/tasks") return store.listTasks();
  if (method === "GET" && url.pathname === "/v1/audit") return store.listAudit();
  if (method === "GET" && url.pathname === "/v1/search") {
    return store.search(url.searchParams.get("q") ?? "");
  }
  if (method === "POST" && url.pathname === "/v1/channels/linkedin/check") {
    const { checkLinkedInMessages, rememberChannelCheck } = await import("../channels/check.js");
    const result = await checkLinkedInMessages({
      store,
      profileDir: runtime.paths.browserProfileDir,
    });
    rememberChannelCheck(store, result);
    return result;
  }
  if (method === "POST" && url.pathname === "/v1/channels/whatsapp/preview") {
    const { previewWhatsAppChats } = await import("../channels/check.js");
    return previewWhatsAppChats({
      settings: loadSettings(store),
      profileDir: runtime.paths.browserProfileDir,
    });
  }
  if (method === "POST" && url.pathname === "/v1/channels/whatsapp/consent") {
    const body = (await readBody(req)) as { chats?: unknown; exportDir?: unknown };
    if (!Array.isArray(body.chats) || body.chats.some((chat) => typeof chat !== "string")) {
      throw badRequest("Choose the WhatsApp chats to read");
    }
    const chats = body.chats.map((chat) => String(chat).trim()).filter(Boolean);
    if (chats.length === 0) throw badRequest("Choose at least one WhatsApp chat");
    const exportDir = typeof body.exportDir === "string" ? body.exportDir.trim() : "";
    if (exportDir) {
      try {
        const { resolveExportDir } = await import("../channels/export-dir.js");
        resolveExportDir(exportDir);
      } catch (error) {
        throw badRequest(error instanceof Error ? error.message : "Invalid WhatsApp export folder");
      }
    }
    return applySettingsPatch(store, {
      whatsappDigestEnabled: true,
      whatsappChats: chats,
      whatsappExportDir: exportDir || undefined,
      whatsappConsentAt: new Date().toISOString(),
    });
  }
  if (method === "POST" && url.pathname === "/v1/channels/whatsapp/disable") {
    return applySettingsPatch(store, {
      whatsappDigestEnabled: false,
      whatsappChats: [],
      whatsappConsentAt: "",
    });
  }
  if (method === "POST" && url.pathname === "/v1/channels/whatsapp/check") {
    const { checkWhatsAppDigest, rememberChannelCheck } = await import("../channels/check.js");
    const result = await checkWhatsAppDigest({
      store,
      settings: loadSettings(store),
      profileDir: runtime.paths.browserProfileDir,
    });
    rememberChannelCheck(store, result);
    return result;
  }
  if (method === "GET" && url.pathname === "/v1/connectors") {
    return Promise.all(
      defaultConnectors({
        store,
        secrets: runtime.secrets,
        clientId: () => loadSettings(store).googleClientId,
      }).map((connector) => connector.status()),
    );
  }
  if (
    method === "POST" &&
    parts[1] === "connectors" &&
    (parts[2] === "gmail" || parts[2] === "calendar") &&
    parts[3] === "connect"
  ) {
    const settings = loadSettings(store);
    if (!settings.googleClientId.trim()) {
      throw badRequest("Set your Google OAuth client id before connecting");
    }
    return beginGoogleConnect({
      connector: parts[2],
      clientId: settings.googleClientId,
      secrets: runtime.secrets,
    });
  }
  if (
    method === "GET" &&
    parts[1] === "connectors" &&
    (parts[2] === "gmail" || parts[2] === "calendar") &&
    parts[3] === "connect"
  ) {
    return googleConnectStatus(parts[2]);
  }
  if (
    method === "POST" &&
    parts[1] === "connectors" &&
    (parts[2] === "gmail" || parts[2] === "calendar") &&
    parts[3] === "disconnect"
  ) {
    await disconnectGoogle(runtime.secrets, parts[2]);
    if (parts[2] === "gmail") {
      store.setSetting("gmailHistoryId", "");
      store.setSetting("gmailLastSync", "");
    } else {
      store.setSetting("calendarSyncToken", "");
      store.setSetting("calendarLastSync", "");
    }
    return { ok: true, connector: parts[2] };
  }
  if (
    method === "POST" &&
    parts[1] === "connectors" &&
    (parts[2] === "gmail" || parts[2] === "calendar") &&
    parts[3] === "sync"
  ) {
    const connector = defaultConnectors({
      store,
      secrets: runtime.secrets,
      clientId: () => loadSettings(store).googleClientId,
    }).find((item) => item.id === parts[2]);
    if (!connector) throw notFound("Connector not found");
    const settings = loadSettings(store);
    const tokens = settings.googleClientId.trim()
      ? await runtime.secrets.get(`oauth:${parts[2]}`)
      : null;
    if (tokens) return connector.sync();
    const google = await import("../channels/google-browser.js");
    const result =
      parts[2] === "gmail"
        ? await google.checkGmailBrowser({
            store,
            profileDir: runtime.paths.browserProfileDir,
          })
        : await google.checkCalendarBrowser({
            store,
            profileDir: runtime.paths.browserProfileDir,
          });
    google.rememberGoogleBrowserCheck(store, result);
    if (result.status === "login") throw badRequest(result.detail);
    return result;
  }
  if (method === "GET" && url.pathname === "/v1/redaction/preview") {
    const settings = loadSettings(store);
    const provider = url.searchParams.get("provider");
    const task = url.searchParams.get("task");
    if (provider === "anthropic" || provider === "openai" || provider === "openai-compatible") {
      const kind = task === "cvFit" || task === "draft" || task === "morningBrief" ? task : "cvFit";
      return buildRedactionPreview(
        store,
        settings,
        provider,
        kind,
        url.searchParams.get("roleId") ?? undefined,
      );
    }
    const providers = cloudProvidersInUse(settings).map((item) =>
      buildRedactionPreview(store, settings, item, "morningBrief"),
    );
    return {
      notice: REDACTION_NOTICE,
      providers,
      required: providers.some((item) => item.required),
    };
  }
  if (method === "POST" && url.pathname === "/v1/redaction/ack") {
    const body = (await readBody(req)) as { provider?: unknown; remember?: unknown };
    if (
      body.provider !== "anthropic" &&
      body.provider !== "openai" &&
      body.provider !== "openai-compatible"
    ) {
      throw badRequest("Redaction acknowledgement is only for cloud providers");
    }
    if (body.remember === true) return acknowledgeRedaction(store, body.provider);
    allowRedactionOnce(body.provider);
    return { ok: true, remembered: false };
  }
  if (method === "GET" && url.pathname === "/v1/settings") {
    return {
      settings: loadSettings(store),
      profile: store.getProfile(),
      secretsBackend: runtime.secrets.backend,
    };
  }
  if (method === "GET" && url.pathname === "/v1/settings/keys") {
    const providers = ["anthropic", "openai", "openai-compatible", "lmstudio"] as const;
    const accounts = providers.map((provider) => providerAccount(provider));
    const refresh = url.searchParams.get("refresh") === "1";
    const present = runtime.secrets.present
      ? await runtime.secrets.present(accounts, { refresh })
      : Object.fromEntries(
          await Promise.all(
            accounts.map(async (account) => [account, Boolean(await runtime.secrets.get(account))]),
          ),
        );
    const keys = Object.fromEntries(
      providers.map((provider) => [provider, Boolean(present[providerAccount(provider)])]),
    ) as Record<(typeof providers)[number], boolean>;
    return { keysPresent: keys, secretsBackend: runtime.secrets.backend };
  }
  if (method === "PUT" && url.pathname === "/v1/settings") {
    const raw = await readBody(req);
    if (raw && typeof raw === "object") {
      for (const key of ["whatsappDigestEnabled", "whatsappChats", "whatsappConsentAt"]) {
        if (key in raw) {
          throw badRequest("WhatsApp consent can only be changed from the consent screen");
        }
      }
    }
    const patch = SettingsPatchSchema.parse(raw);
    if (patch.whatsappExportDir?.trim()) {
      try {
        const { resolveExportDir } = await import("../channels/export-dir.js");
        resolveExportDir(patch.whatsappExportDir);
      } catch (error) {
        throw badRequest(error instanceof Error ? error.message : "Invalid WhatsApp export folder");
      }
    }
    if (patch.taskModels) {
      for (const choice of Object.values(patch.taskModels)) {
        if (!choice) continue;
        if (!modelMatchesProvider(choice.provider, choice.model)) {
          throw badRequest(modelProviderMismatchMessage(choice.provider, choice.model));
        }
      }
    }
    if (patch.cvDefaults) {
      const known = new Set(store.listCvVariants().map((variant) => variant.id));
      for (const id of Object.values(patch.cvDefaults)) {
        if (!known.has(id)) throw badRequest("cvDefaults refers to an unknown CV");
      }
    }
    if (process.env.JOBSEEKER_V2_TEST_ALLOW_PRIVATE_SWEEP !== "1") {
      for (const target of [...(patch.careersUrls ?? []), ...(patch.linkedinUrls ?? [])]) {
        try {
          assertPublicHttpsUrl(target);
        } catch (error) {
          throw badRequest(error instanceof Error ? error.message : "Invalid sweep target");
        }
      }
    }
    return applySettingsPatch(store, patch);
  }
  if (method === "PUT" && url.pathname === "/v1/settings/keys") {
    const parsed = ProviderKeySchema.parse(await readBody(req));
    await runtime.secrets.set(providerAccount(parsed.provider), parsed.apiKey);
    return { ok: true, provider: parsed.provider, backend: runtime.secrets.backend };
  }
  if (method === "DELETE" && url.pathname === "/v1/settings/keys") {
    const parsed = ProviderKeySchema.pick({ provider: true }).parse(await readBody(req));
    await runtime.secrets.delete(providerAccount(parsed.provider));
    return { ok: true, provider: parsed.provider };
  }
  if (method === "GET" && url.pathname === "/v1/settings/google-secret") {
    return { stored: Boolean(await runtime.secrets.get(GOOGLE_CLIENT_SECRET_ACCOUNT)) };
  }
  if (method === "PUT" && url.pathname === "/v1/settings/google-secret") {
    const body = (await readBody(req)) as { clientSecret?: unknown };
    if (typeof body.clientSecret !== "string" || !body.clientSecret.trim()) {
      throw badRequest("Google client secret must be a non-empty string");
    }
    await runtime.secrets.set(GOOGLE_CLIENT_SECRET_ACCOUNT, body.clientSecret.trim());
    return { ok: true, stored: true };
  }
  if (method === "DELETE" && url.pathname === "/v1/settings/google-secret") {
    await runtime.secrets.delete(GOOGLE_CLIENT_SECRET_ACCOUNT);
    return { ok: true, stored: false };
  }
  if (method === "POST" && url.pathname === "/v1/providers/test") {
    const body = (await readBody(req)) as { provider?: unknown; baseUrl?: unknown };
    if (typeof body.provider !== "string") throw badRequest("Choose a provider");
    const settings = loadSettings(store);
    const provider = body.provider;
    const baseUrl =
      typeof body.baseUrl === "string" && body.baseUrl.trim()
        ? body.baseUrl.trim()
        : provider === "ollama"
          ? settings.providers.ollama.baseUrl
          : provider === "lmstudio"
            ? settings.providers.lmstudio.baseUrl
            : provider === "openai-compatible"
              ? settings.providers["openai-compatible"].baseUrl
              : provider === "openai"
                ? "https://api.openai.com/v1"
                : "https://api.anthropic.com";
    if (!baseUrl) throw badRequest("Set an endpoint before testing");
    const key =
      provider === "ollama"
        ? null
        : await runtime.secrets.get(providerAccount(provider as "openai"));
    if (provider !== "ollama" && provider !== "lmstudio" && !key) {
      throw badRequest("Save the API key in the OS keychain before testing");
    }
    const headers: Record<string, string> = {};
    if (key) headers.authorization = `Bearer ${key}`;
    if (provider === "anthropic" && key) {
      headers["x-api-key"] = key;
      headers["anthropic-version"] = "2023-06-01";
    }
    const root = baseUrl.replace(/\/$/, "");
    const modelsUrl = provider === "anthropic" ? `${root}/v1/models` : `${root}/models`;
    const response = await fetch(modelsUrl, {
      headers,
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) throw badRequest(`Connection failed (${response.status})`);
    return { ok: true, provider };
  }
  if (method === "PUT" && url.pathname === "/v1/profile") {
    const parsed = ProfilePatchSchema.parse(await readBody(req));
    const current = store.getProfile();
    let criteria: Record<string, unknown> = {};
    try {
      criteria = JSON.parse(current.criteria_json || "{}") as Record<string, unknown>;
    } catch {
      criteria = {};
    }
    if (parsed.cvText && (parsed.cvText.includes("\u0000") || parsed.cvText.startsWith("%PDF"))) {
      throw badRequest("CV text must be plain text. Upload a .txt or .md file.");
    }
    if (parsed.title !== undefined) criteria.title = parsed.title;
    if (parsed.locations !== undefined) criteria.locations = parsed.locations;
    if (parsed.workMode !== undefined) criteria.workMode = parsed.workMode;
    return store.setProfile({
      display_name: parsed.displayName,
      cv_filename: parsed.cvFilename,
      cv_text: parsed.cvText,
      criteria_json: JSON.stringify(criteria),
    });
  }
  if (method === "POST" && url.pathname === "/v1/seed") {
    if (!storeIsEmpty(store))
      throw conflict("Sample data can only be loaded into an empty database");
    seedSample(store);
    return { ok: true, counts: store.counts() };
  }
  if (method === "GET" && url.pathname === "/v1/import/v07") {
    const folder = url.searchParams.get("path") ?? "";
    const resolved = path.resolve(folder);
    if (!folder || !fs.existsSync(resolved) || !fs.statSync(resolved).isDirectory()) {
      throw badRequest("Import path must be an existing directory");
    }
    return inspectV07(resolved);
  }
  if (method === "POST" && url.pathname === "/v1/import/v07") {
    const parsed = ImportPathSchema.parse(await readBody(req));
    const resolved = path.resolve(parsed.path);
    if (!fs.existsSync(resolved) || !fs.statSync(resolved).isDirectory()) {
      throw badRequest("Import path must be an existing directory");
    }
    return importV07(store, resolved);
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
  if (method === "GET" && url.pathname === "/v1/run") {
    const raw = store.getSetting("lastDailyRun");
    const latestReceipt = store.latestRun()?.receipt_json;
    const receipt = raw
      ? JSON.parse(raw)
      : latestReceipt
        ? JSON.parse(latestReceipt)
        : { steps: [], sent: 0, channels: [] };
    if (!Array.isArray(receipt.steps)) receipt.steps = [];
    const latest = store.latestRun();
    return {
      ...receipt,
      startedAt: latest?.started_at ?? null,
      finishedAt: latest?.finished_at ?? null,
      status: latest?.status ?? "idle",
      history: store.listRuns(10).map((run) => ({
        id: run.id,
        startedAt: run.started_at,
        finishedAt: run.finished_at,
        status: run.status,
      })),
    };
  }
  if (method === "POST" && url.pathname === "/v1/run/continue") {
    return continueDailyRun({
      store,
      secrets: runtime.secrets,
      gate: runtime.gate,
      registry,
      profileDir: runtime.paths.browserProfileDir,
    });
  }
  if (method === "POST" && url.pathname === "/v1/run") {
    return runDaily({
      store,
      secrets: runtime.secrets,
      gate: runtime.gate,
      registry,
      profileDir: runtime.paths.browserProfileDir,
    });
  }
  if (method === "POST" && url.pathname === "/v1/run/retry") {
    const body = (await readBody(req)) as { step?: unknown };
    if (
      body.step !== "sync" &&
      body.step !== "sweep" &&
      body.step !== "linkedin" &&
      body.step !== "whatsapp" &&
      body.step !== "fit" &&
      body.step !== "brief" &&
      body.step !== "drafts"
    ) {
      throw badRequest("Retry step must be sync, sweep, linkedin, whatsapp, fit, brief, or drafts");
    }
    return retryDailyStep(
      {
        store,
        secrets: runtime.secrets,
        gate: runtime.gate,
        registry,
        profileDir: runtime.paths.browserProfileDir,
      },
      body.step,
    );
  }
  if (method === "GET" && url.pathname === "/v1/mirror") {
    runtime.mirror();
    return { path: runtime.paths.mirrorDir };
  }
  throw notFound();
}

function serveUi(uiDir: string, pathname: string, res: http.ServerResponse): void {
  const safe = pathname === "/" ? "/index.html" : pathname;
  const file = path.normalize(path.join(uiDir, safe));
  const root = path.normalize(uiDir);
  if (!file.startsWith(root)) {
    send(res, 403, { error: "Forbidden" });
    return;
  }
  const target =
    fs.existsSync(file) && fs.statSync(file).isFile() ? file : path.join(uiDir, "index.html");
  if (!fs.existsSync(target)) {
    send(res, 404, { error: "UI not built" });
    return;
  }
  const ext = path.extname(target);
  const types: Record<string, string> = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".ico": "image/x-icon",
  };
  res.writeHead(200, {
    "content-type": types[ext] ?? "application/octet-stream",
    "content-security-policy":
      "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'",
    "x-content-type-options": "nosniff",
  });
  fs.createReadStream(target).pipe(res);
}

function clearConnectionFile(file: string): void {
  try {
    fs.unlinkSync(file);
  } catch {
    // Already gone.
  }
}

export function startApi(runtime: Runtime, options?: ApiOptions): Promise<http.Server> {
  const host = options?.host ?? DEFAULT_HOST;
  const port = options?.port ?? Number(process.env.JOBSEEKER_V2_PORT ?? DEFAULT_PORT);
  const devUi = options?.devUi ?? process.env.JOBSEEKER_V2_DEV_UI === "1";
  if (host !== "127.0.0.1" && host !== "::1") {
    throw new Error("Daemon must bind to localhost");
  }
  const server = createApiServer(runtime, { ...options, port, devUi });
  const cleanup = () => clearConnectionFile(runtime.paths.connectionFile);
  return new Promise((resolve, reject) => {
    server.listen(port, host, () => {
      const address = server.address();
      const boundPort = typeof address === "object" && address ? address.port : port;
      writePrivateFile(
        runtime.paths.connectionFile,
        JSON.stringify(
          { host, port: boundPort, pid: process.pid, tokenFile: runtime.paths.tokenFile },
          null,
          2,
        ),
      );
      const stop = () => {
        cleanup();
        server.close();
      };
      process.once("SIGINT", stop);
      process.once("SIGTERM", stop);
      server.on("close", cleanup);
      startDailySchedule(runtime);
      logLine(`daemon listening on http://${host}:${boundPort}`);
      resolve(server);
    });
    server.on("error", reject);
  });
}
