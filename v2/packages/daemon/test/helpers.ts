import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRuntime, type Runtime } from "../src/runtime.js";

export function tempRuntime(): { runtime: Runtime; home: string; cleanup: () => void } {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "jobseeker-v2-"));
  const runtime = createRuntime(home, { memorySecrets: true });
  return {
    runtime,
    home,
    cleanup: () => {
      runtime.store.close();
      fs.rmSync(home, { recursive: true, force: true });
    },
  };
}
