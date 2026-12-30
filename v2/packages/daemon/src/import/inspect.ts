import fs from "node:fs";
import path from "node:path";

export function inspectV07(dataDir: string): {
  path: string;
  found: Record<string, boolean>;
  files: string[];
} {
  const names = [
    "profile.md",
    "criteria.md",
    "companies.md",
    "roles.md",
    "applications.md",
    "contacts.md",
    "tasks.md",
  ];
  const found: Record<string, boolean> = {};
  const files: string[] = [];
  for (const name of names) {
    const exists = fs.existsSync(path.join(dataDir, name));
    found[name] = exists;
    if (exists) files.push(name);
  }
  const markets = path.join(dataDir, "markets");
  found.markets = fs.existsSync(markets);
  if (found.markets) files.push("markets/");
  return { path: dataDir, found, files };
}
