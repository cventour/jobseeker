import { ApprovalGate } from "./approvals/gate.js";
import { SqliteStore } from "./db/sqlite.js";
import { JobStore } from "./db/store.js";
import { writeMarkdownMirror } from "./mirror/markdown.js";
import { appPaths, ensureHome, type AppPaths } from "./paths.js";
import { ProviderRegistry } from "./providers/registry.js";
import { createSecretStore, type SecretStore } from "./secrets/keychain.js";
import { loadSettings } from "./settings.js";
import { loadOrCreateToken } from "./auth.js";

export interface Runtime {
  paths: AppPaths;
  store: JobStore;
  secrets: SecretStore;
  gate: ApprovalGate;
  registry: ProviderRegistry;
  token: string;
  mirror: () => void;
}

export function createRuntime(home?: string, options?: { memorySecrets?: boolean }): Runtime {
  const paths = appPaths(home);
  ensureHome(paths);
  const sql = new SqliteStore(paths.dbFile);
  const store = new JobStore(sql);
  store.getProfile();
  const secrets = createSecretStore(paths.home, options?.memorySecrets);
  const gate = new ApprovalGate(store);
  const registry = new ProviderRegistry(() => loadSettings(store), secrets);
  const token = loadOrCreateToken(paths.tokenFile);
  const mirror = () => writeMarkdownMirror(store, paths.mirrorDir);
  return { paths, store, secrets, gate, registry, token, mirror };
}
