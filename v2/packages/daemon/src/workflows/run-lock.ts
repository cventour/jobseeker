import fs from "node:fs";
import path from "node:path";

export function runLockPath(home: string): string {
  return path.join(home, "daily-run.lock");
}

export async function withRunLock<T>(home: string, work: () => Promise<T>): Promise<T> {
  const file = runLockPath(home);
  fs.mkdirSync(home, { recursive: true, mode: 0o700 });
  let handle: number;
  try {
    handle = fs.openSync(file, "wx");
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code !== "EEXIST") throw error;
    const owner = Number(fs.readFileSync(file, "utf8"));
    let alive = false;
    if (Number.isInteger(owner) && owner > 0) {
      try {
        process.kill(owner, 0);
        alive = true;
      } catch {
        alive = false;
      }
    }
    if (alive) throw new Error("A daily run is already in progress");
    fs.rmSync(file, { force: true });
    return withRunLock(home, work);
  }
  try {
    fs.writeFileSync(handle, String(process.pid));
    return await work();
  } finally {
    fs.closeSync(handle);
    fs.rmSync(file, { force: true });
  }
}
