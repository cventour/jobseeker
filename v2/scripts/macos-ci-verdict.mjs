export function macosCiVerdict(results) {
  if (results.some((result) => result === "success")) {
    return { ok: true, status: "passed" };
  }
  if (results.some((result) => result === "failure")) {
    return { ok: false, status: "failed" };
  }
  return { ok: true, status: "macOS unverified" };
}

const invokedDirectly = process.argv[1] && process.argv[1].endsWith("macos-ci-verdict.mjs");
if (invokedDirectly && process.argv.length > 2) {
  const verdict = macosCiVerdict(process.argv.slice(2));
  console.log(verdict.status);
  if (!verdict.ok) process.exit(1);
}
