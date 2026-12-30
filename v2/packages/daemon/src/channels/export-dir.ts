import fs from "node:fs";
import path from "node:path";

export function resolveExportDir(exportDir: string): string {
  const trimmed = exportDir.trim();
  if (!trimmed) throw new Error("WhatsApp export folder is empty.");
  if (!path.isAbsolute(trimmed)) {
    throw new Error("WhatsApp export folder must be an absolute path.");
  }
  if (!fs.existsSync(trimmed)) {
    throw new Error("WhatsApp export folder does not exist.");
  }
  const real = fs.realpathSync(trimmed);
  if (!fs.statSync(real).isDirectory()) {
    throw new Error("WhatsApp export folder must be a directory.");
  }
  return real;
}

function isInside(root: string, candidate: string): boolean {
  const relative = path.relative(root, candidate);
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}

export function listSafeExportFiles(exportDir: string): string[] {
  const root = resolveExportDir(exportDir);
  return fs.readdirSync(root).flatMap((name) => {
    if (!name.toLowerCase().endsWith(".txt")) return [];
    const joined = path.join(root, name);
    try {
      const real = fs.realpathSync(joined);
      if (!isInside(root, real)) return [];
      if (!fs.statSync(real).isFile()) return [];
      return [real];
    } catch {
      return [];
    }
  });
}
