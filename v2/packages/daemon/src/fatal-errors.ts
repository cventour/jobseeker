import { logLine } from "./log.js";

function describeError(error: unknown): { message: string; stack: string } {
  if (error instanceof Error) {
    return { message: error.message, stack: error.stack ?? "" };
  }
  return { message: String(error), stack: "" };
}

/** Log a fatal process error and exit. Sweep failures must never reach here. */
export function installFatalErrorHandlers(): void {
  const stop = (kind: string, error: unknown) => {
    logLine(kind, describeError(error));
    process.exit(1);
  };
  process.on("unhandledRejection", (reason) => {
    stop("unhandled rejection", reason);
  });
  process.on("uncaughtException", (error) => {
    stop("uncaught exception", error);
  });
}
