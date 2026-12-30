import { spawn, spawnSync } from "node:child_process";
import { logLine } from "../log.js";

const SERVICE = "ai.jobseeker.v2";

export interface SecretStore {
  get(account: string): Promise<string | null>;
  set(account: string, secret: string): Promise<void>;
  delete(account: string): Promise<void>;
  /** Presence only. Implementations must not retain secret values. */
  present?(accounts: string[], options?: { refresh?: boolean }): Promise<Record<string, boolean>>;
  backend: string;
}

export class MemorySecretStore implements SecretStore {
  readonly backend = "memory";
  private readonly data = new Map<string, string>();
  async get(account: string): Promise<string | null> {
    return this.data.get(account) ?? null;
  }
  async set(account: string, secret: string): Promise<void> {
    this.data.set(account, secret);
  }
  async delete(account: string): Promise<void> {
    this.data.delete(account);
  }
  async present(accounts: string[]): Promise<Record<string, boolean>> {
    return Object.fromEntries(accounts.map((account) => [account, this.data.has(account)]));
  }
}

export class EnvSecretStore implements SecretStore {
  readonly backend = "environment";
  async get(account: string): Promise<string | null> {
    const key = envName(account);
    return process.env[key]?.trim() || null;
  }
  async set(): Promise<void> {
    throw new Error(
      "Environment-variable keys are read-only. Set the variable before starting JobSeeker.",
    );
  }
  async delete(): Promise<void> {
    // Environment keys are not deleted by the app.
  }
}

export function sameStoredSecret(existing: string | null, next: string): boolean {
  return Boolean(existing) && existing === next;
}

function envName(account: string): string {
  return `JOBSEEKER_KEY_${account
    .replace(/^provider:/, "")
    .replace(/[^A-Za-z0-9]+/g, "_")
    .toUpperCase()}`;
}

function run(
  command: string,
  args: string[],
  input?: string,
): Promise<{ ok: boolean; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    const child = spawn(command, args, { windowsHide: true });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      stdout += String(chunk);
    });
    child.stderr.on("data", (chunk) => {
      stderr += String(chunk);
    });
    child.on("error", () => resolve({ ok: false, stdout: "", stderr: "spawn failed" }));
    child.on("close", (code) => resolve({ ok: code === 0, stdout: stdout.trim(), stderr }));
    if (input !== undefined) {
      child.stdin.write(input);
    }
    child.stdin.end();
  });
}

export class OsKeychainStore implements SecretStore {
  readonly backend = "os-keychain";
  private readonly presence = new Map<string, boolean>();

  async present(
    accounts: string[],
    options?: { refresh?: boolean },
  ): Promise<Record<string, boolean>> {
    if (options?.refresh) {
      for (const account of accounts) this.presence.delete(account);
    }
    const missing = accounts.filter((account) => !this.presence.has(account));
    if (missing.length > 0) {
      const found = await this.lookupPresence(missing);
      for (const account of missing) this.presence.set(account, Boolean(found[account]));
    }
    return Object.fromEntries(
      accounts.map((account) => [account, this.presence.get(account) === true]),
    );
  }

  async get(account: string): Promise<string | null> {
    const env = await new EnvSecretStore().get(account);
    if (env) return env;
    return this.readOsSecret(account);
  }

  private async readOsSecret(account: string): Promise<string | null> {
    try {
      if (process.platform === "darwin") {
        const result = await run("security", [
          "find-generic-password",
          "-s",
          SERVICE,
          "-a",
          account,
          "-w",
        ]);
        return result.ok ? result.stdout : null;
      }
      if (process.platform === "win32") {
        const script = windowsReadScript(account);
        const result = await run("powershell.exe", [
          "-NoProfile",
          "-NonInteractive",
          "-Command",
          script,
        ]);
        return result.ok ? result.stdout : null;
      }
      const result = await run("secret-tool", ["lookup", "service", SERVICE, "account", account]);
      return result.ok && result.stdout.trim() ? result.stdout.trim() : null;
    } catch {
      return null;
    }
  }

  async set(account: string, secret: string): Promise<void> {
    const existing = await this.readOsSecret(account);
    if (sameStoredSecret(existing, secret)) {
      this.presence.set(account, true);
      return;
    }
    if (process.platform === "darwin") {
      await run("security", ["delete-generic-password", "-s", SERVICE, "-a", account]);
      // `-w` is last so the secret is read from stdin, never from argv.
      const result = await run(
        "security",
        ["add-generic-password", "-s", SERVICE, "-a", account, "-w"],
        `${secret}\n`,
      );
      if (!result.ok) {
        throw new Error("Could not store the key in the macOS keychain.");
      }
      this.presence.set(account, true);
      return;
    }
    if (process.platform === "win32") {
      const script = windowsWriteScript(account);
      const result = await new Promise<{ ok: boolean; stderr: string; code: number | null }>(
        (resolve) => {
          const child = spawn(
            "powershell.exe",
            ["-NoProfile", "-NonInteractive", "-Command", script],
            {
              windowsHide: true,
              env: { ...process.env, JOBSEEKER_SECRET: secret },
            },
          );
          let stderr = "";
          child.stderr.on("data", (chunk) => {
            stderr += String(chunk);
          });
          child.on("error", () => resolve({ ok: false, stderr: "spawn failed", code: null }));
          child.on("close", (code) => resolve({ ok: code === 0, stderr, code }));
        },
      );
      if (!result.ok) {
        const winError =
          result.stderr.match(/JOBSEEKER_CRED_ERROR=(\d+)/)?.[1] ??
          (result.code == null ? "spawn" : String(result.code));
        logLine("windows credential write failed", { account, winError });
        throw new Error("Could not store the key in Windows Credential Manager.");
      }
      this.presence.set(account, true);
      return;
    }
    const result = spawnSync(
      "secret-tool",
      ["store", "--label", `JobSeeker ${account}`, "service", SERVICE, "account", account],
      { encoding: "utf8", input: secret },
    );
    if (result.status !== 0) {
      throw new Error(
        "No OS keychain is available. JobSeeker will not write API keys to a plaintext file. Set JOBSEEKER_KEY_<PROVIDER> instead.",
      );
    }
    this.presence.set(account, true);
  }

  async delete(account: string): Promise<void> {
    this.presence.delete(account);
    if (process.platform === "darwin") {
      await run("security", ["delete-generic-password", "-s", SERVICE, "-a", account]);
    } else if (process.platform === "win32") {
      spawnSync("cmdkey", [`/delete:${SERVICE}:${account}`], { windowsHide: true });
    } else {
      spawnSync("secret-tool", ["clear", "service", SERVICE, "account", account]);
    }
  }

  private async lookupPresence(accounts: string[]): Promise<Record<string, boolean>> {
    const found: Record<string, boolean> = {};
    for (const account of accounts) {
      found[account] = Boolean(await new EnvSecretStore().get(account));
    }
    const remaining = accounts.filter((account) => !found[account]);
    if (remaining.length === 0) return found;
    if (process.platform === "win32") {
      const listed = await run("powershell.exe", [
        "-NoProfile",
        "-NonInteractive",
        "-Command",
        windowsEnumerateScript(),
      ]);
      const targets = new Set(
        listed.stdout
          .split(/\r?\n/)
          .map((line) => line.trim())
          .filter(Boolean),
      );
      for (const account of remaining) {
        found[account] = targets.has(`${SERVICE}:${account}`);
      }
      return found;
    }
    for (const account of remaining) {
      if (process.platform === "darwin") {
        const result = await run("security", [
          "find-generic-password",
          "-s",
          SERVICE,
          "-a",
          account,
        ]);
        found[account] = result.ok;
      } else {
        const result = await run("secret-tool", ["lookup", "service", SERVICE, "account", account]);
        found[account] = result.ok && Boolean(result.stdout.trim());
      }
    }
    return found;
  }
}

export function windowsEnumerateScript(): string {
  return `
    $ErrorActionPreference = 'Stop'
    Add-Type -Namespace JobSeeker -Name Enum -MemberDefinition @"
    [DllImport("advapi32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
    public static extern bool CredEnumerate(string filter, int flags, out int count, out IntPtr creds);
    [DllImport("advapi32.dll")] public static extern void CredFree(IntPtr cred);
    [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)]
    public struct CREDENTIAL {
      public int Flags; public int Type; public string TargetName; public string Comment;
      public System.Runtime.InteropServices.ComTypes.FILETIME LastWritten;
      public int CredentialBlobSize; public IntPtr CredentialBlob; public int Persist;
      public int AttributeCount; public IntPtr Attributes; public string TargetAlias; public string UserName;
    }
"@
    $count = 0
    $ptr = [IntPtr]::Zero
    if (-not [JobSeeker.Enum]::CredEnumerate('${SERVICE}*', 0, [ref]$count, [ref]$ptr)) { exit 0 }
    $offset = 0
    for ($i = 0; $i -lt $count; $i++) {
      $credPtr = [Runtime.InteropServices.Marshal]::ReadIntPtr($ptr, $offset)
      $cred = [Runtime.InteropServices.Marshal]::PtrToStructure($credPtr, [type][JobSeeker.Enum+CREDENTIAL])
      [Console]::Out.WriteLine($cred.TargetName)
      $offset += [IntPtr]::Size
    }
    [JobSeeker.Enum]::CredFree($ptr)
  `;
}

function windowsReadScript(account: string): string {
  return `
    $ErrorActionPreference = 'Stop'
    Add-Type -Namespace JobSeeker -Name Native -MemberDefinition @"
    [DllImport("advapi32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
    public static extern bool CredRead(string target, int type, int flags, out IntPtr cred);
    [DllImport("advapi32.dll")] public static extern void CredFree(IntPtr cred);
    [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)]
    public struct CREDENTIAL {
      public int Flags; public int Type; public string TargetName; public string Comment;
      public System.Runtime.InteropServices.ComTypes.FILETIME LastWritten;
      public int CredentialBlobSize; public IntPtr CredentialBlob; public int Persist;
      public int AttributeCount; public IntPtr Attributes; public string TargetAlias; public string UserName;
    }
"@
    $ptr = [IntPtr]::Zero
    if (-not [JobSeeker.Native]::CredRead('${SERVICE}:${account}', 1, 0, [ref]$ptr)) { exit 2 }
    $cred = [Runtime.InteropServices.Marshal]::PtrToStructure($ptr, [type][JobSeeker.Native+CREDENTIAL])
    $bytes = New-Object byte[] $cred.CredentialBlobSize
    [Runtime.InteropServices.Marshal]::Copy($cred.CredentialBlob, $bytes, 0, $cred.CredentialBlobSize)
    [JobSeeker.Native]::CredFree($ptr)
    [Console]::Out.Write([Text.Encoding]::Unicode.GetString($bytes))
  `;
}

export function windowsWriteScript(account: string): string {
  return `
    $ErrorActionPreference = 'Stop'
    Add-Type -Namespace JobSeeker -Name Native -MemberDefinition @"
    [DllImport("advapi32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
    public static extern bool CredWrite(ref CREDENTIAL cred, int flags);
    [DllImport("advapi32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
    public static extern bool CredDelete(string target, int type, int flags);
    [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)]
    public struct CREDENTIAL {
      public int Flags; public int Type; public string TargetName; public string Comment;
      public System.Runtime.InteropServices.ComTypes.FILETIME LastWritten;
      public int CredentialBlobSize; public IntPtr CredentialBlob; public int Persist;
      public int AttributeCount; public IntPtr Attributes; public string TargetAlias; public string UserName;
    }
"@
    $secret = $env:JOBSEEKER_SECRET
    $bytes = [Text.Encoding]::Unicode.GetBytes($secret)
    $ptr = [Runtime.InteropServices.Marshal]::AllocHGlobal($bytes.Length)
    [Runtime.InteropServices.Marshal]::Copy($bytes, 0, $ptr, $bytes.Length)
    $cred = New-Object JobSeeker.Native+CREDENTIAL
    $cred.Type = 1
    $cred.TargetName = '${SERVICE}:${account}'
    $cred.CredentialBlobSize = $bytes.Length
    $cred.CredentialBlob = $ptr
    $cred.Persist = 2
    $cred.UserName = 'jobseeker'
    [void][JobSeeker.Native]::CredDelete($cred.TargetName, 1, 0)
    $wrote = [JobSeeker.Native]::CredWrite([ref]$cred, 0)
    if (-not $wrote) {
      $cred.Persist = 1
      $wrote = [JobSeeker.Native]::CredWrite([ref]$cred, 0)
    }
    if (-not $wrote) {
      $code = [Runtime.InteropServices.Marshal]::GetLastWin32Error()
      [Console]::Error.WriteLine("JOBSEEKER_CRED_ERROR=$code")
      [Runtime.InteropServices.Marshal]::FreeHGlobal($ptr)
      exit 2
    }
    [Runtime.InteropServices.Marshal]::FreeHGlobal($ptr)
  `;
}

export function createSecretStore(_home: string, memory = false): SecretStore {
  if (memory || process.env.JOBSEEKER_V2_MEMORY_SECRETS === "1") {
    return new MemorySecretStore();
  }
  logLine("secret store: OS keychain, with environment-variable fallback for reads");
  return new OsKeychainStore();
}

export function providerAccount(provider: string): string {
  return `provider:${provider}`;
}
