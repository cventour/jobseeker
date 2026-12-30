import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export interface AppPaths {
  home: string;
  dbFile: string;
  tokenFile: string;
  mirrorDir: string;
  logFile: string;
  connectionFile: string;
  browserProfileDir: string;
}

export function resolveHome(override?: string): string {
  if (override && override.trim()) return path.resolve(override);
  if (process.env.JOBSEEKER_V2_HOME?.trim()) {
    return path.resolve(process.env.JOBSEEKER_V2_HOME);
  }
  return path.join(os.homedir(), ".jobseeker-v2");
}

export function appPaths(home = resolveHome()): AppPaths {
  return {
    home,
    dbFile: path.join(home, "jobseeker.sqlite"),
    tokenFile: path.join(home, "daemon.token"),
    mirrorDir: path.join(home, "mirror"),
    logFile: path.join(home, "daemon.log"),
    connectionFile: path.join(home, "connection.json"),
    browserProfileDir: path.join(home, "browser-profile"),
  };
}

export function ensureHome(paths: AppPaths): void {
  fs.mkdirSync(paths.home, { recursive: true, mode: 0o700 });
  fs.mkdirSync(paths.mirrorDir, { recursive: true, mode: 0o700 });
}

export function writePrivateFile(file: string, contents: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  fs.writeFileSync(file, contents, { encoding: "utf8", mode: 0o600 });
  try {
    fs.chmodSync(file, 0o600);
  } catch {
    // Windows does not honour POSIX modes; the file still lives in the user profile.
  }
}
