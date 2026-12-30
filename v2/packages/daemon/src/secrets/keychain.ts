import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { writePrivateFile } from "../paths.js";

const SERVICE = "ai.jobseeker.v2";

export interface SecretStore {
  get(account: string): Promise<string | null>;
  set(account: string, secret: string): Promise<void>;
  delete(account: string): Promise<void>;
}

export class MemorySecretStore implements SecretStore {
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
}

/** File fallback used in tests and when the OS keychain is unavailable. Never logs values. */
export class FileSecretStore implements SecretStore {
  constructor(private readonly file: string) {}

  private read(): Record<string, string> {
    if (!fs.existsSync(this.file)) return {};
    try {
      return JSON.parse(fs.readFileSync(this.file, "utf8")) as Record<string, string>;
    } catch {
      return {};
    }
  }

  private write(data: Record<string, string>): void {
    writePrivateFile(this.file, JSON.stringify(data));
  }

  async get(account: string): Promise<string | null> {
    return this.read()[account] ?? null;
  }
  async set(account: string, secret: string): Promise<void> {
    const data = this.read();
    data[account] = secret;
    this.write(data);
  }
  async delete(account: string): Promise<void> {
    const data = this.read();
    delete data[account];
    this.write(data);
  }
}

function run(command: string, args: string[], input?: string): { ok: boolean; stdout: string } {
  const result = spawnSync(command, args, {
    encoding: "utf8",
    input,
    windowsHide: true,
  });
  return { ok: result.status === 0, stdout: (result.stdout ?? "").trim() };
}

export class OsKeychainStore implements SecretStore {
  constructor(private readonly fallback: SecretStore) {}

  async get(account: string): Promise<string | null> {
    try {
      if (process.platform === "darwin") {
        const result = run("security", [
          "find-generic-password",
          "-s",
          SERVICE,
          "-a",
          account,
          "-w",
        ]);
        return result.ok ? result.stdout : this.fallback.get(account);
      }
      if (process.platform === "win32") {
        const script = `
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
        const result = run("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script]);
        return result.ok ? result.stdout : this.fallback.get(account);
      }
      const result = run("secret-tool", ["lookup", "service", SERVICE, "account", account]);
      return result.ok && result.stdout ? result.stdout : this.fallback.get(account);
    } catch {
      return this.fallback.get(account);
    }
  }

  async set(account: string, secret: string): Promise<void> {
    try {
      if (process.platform === "darwin") {
        run("security", ["delete-generic-password", "-s", SERVICE, "-a", account]);
        const result = run("security", [
          "add-generic-password",
          "-s",
          SERVICE,
          "-a",
          account,
          "-w",
          secret,
        ]);
        if (result.ok) return;
      } else if (process.platform === "win32") {
        const script = `
          $ErrorActionPreference = 'Stop'
          cmdkey /generic:${SERVICE}:${account} /user:jobseeker /pass:$env:JOBSEEKER_SECRET | Out-Null
        `;
        const result = spawnSync(
          "powershell.exe",
          ["-NoProfile", "-NonInteractive", "-Command", script],
          { encoding: "utf8", env: { ...process.env, JOBSEEKER_SECRET: secret }, windowsHide: true },
        );
        if (result.status === 0) return;
      } else {
        const result = spawnSync(
          "secret-tool",
          ["store", "--label", `JobSeeker ${account}`, "service", SERVICE, "account", account],
          { encoding: "utf8", input: secret },
        );
        if (result.status === 0) return;
      }
    } catch {
      // Fall through to the private file store.
    }
    await this.fallback.set(account, secret);
  }

  async delete(account: string): Promise<void> {
    if (process.platform === "darwin") {
      run("security", ["delete-generic-password", "-s", SERVICE, "-a", account]);
    } else if (process.platform === "win32") {
      run("cmdkey", [`/delete:${SERVICE}:${account}`]);
    } else {
      run("secret-tool", ["clear", "service", SERVICE, "account", account]);
    }
    await this.fallback.delete(account);
  }
}

export function createSecretStore(home: string, memory = false): SecretStore {
  if (memory || process.env.JOBSEEKER_V2_MEMORY_SECRETS === "1") {
    return new MemorySecretStore();
  }
  const fallback = new FileSecretStore(path.join(home, "secrets.fallback.json"));
  if (process.env.JOBSEEKER_V2_FILE_SECRETS === "1") return fallback;
  return new OsKeychainStore(fallback);
}

export function providerAccount(provider: string): string {
  return `provider:${provider}`;
}
