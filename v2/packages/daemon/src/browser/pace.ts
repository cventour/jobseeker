const lastHit = new Map<string, number>();
const queues = new Map<string, Promise<void>>();

export function delayForHost(random = Math.random): number {
  return 2000 + Math.floor(random() * 3000);
}

export async function paceHost(
  host: string,
  options?: { delayMs?: number; now?: () => number; sleep?: (ms: number) => Promise<void> },
): Promise<void> {
  const previous = queues.get(host) ?? Promise.resolve();
  let release: () => void = () => undefined;
  const current = new Promise<void>((resolve) => {
    release = resolve;
  });
  queues.set(
    host,
    previous.then(() => current),
  );
  await previous;
  try {
    const delay = options?.delayMs ?? delayForHost();
    const now = options?.now ?? Date.now;
    const sleep =
      options?.sleep ?? ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms)));
    const elapsed = now() - (lastHit.get(host) ?? 0);
    if (delay > 0 && elapsed < delay) await sleep(delay - elapsed);
    lastHit.set(host, now());
  } finally {
    release();
  }
}

export function backoffMs(attempt: number): number {
  return Math.min(8000, 1000 * 2 ** attempt);
}
