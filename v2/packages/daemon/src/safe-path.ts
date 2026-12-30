import path from "node:path";
import { assertSafeId } from "@jobseeker/core";

export function resolveInside(root: string, ...parts: string[]): string {
  const resolvedRoot = path.resolve(root);
  const target = path.resolve(resolvedRoot, ...parts);
  const prefix = resolvedRoot.endsWith(path.sep) ? resolvedRoot : `${resolvedRoot}${path.sep}`;
  if (target !== resolvedRoot && !target.startsWith(prefix)) {
    throw new Error("Refusing to write outside the mirror directory");
  }
  return target;
}

export function mirrorRecordPath(mirrorDir: string, folder: string, id: string): string {
  const safe = assertSafeId(id);
  if (folder.includes("..") || folder.includes("/") || folder.includes("\\")) {
    throw new Error("Invalid mirror folder");
  }
  return resolveInside(mirrorDir, folder, `${safe}.md`);
}
