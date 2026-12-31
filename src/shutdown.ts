import type { Server } from "node:http";
import type { TrainStore } from "./store.ts";

/** Fallback for hung keep-alive sockets: force exit after this long. */
export const DEFAULT_SHUTDOWN_TIMEOUT_MS = 5000;

/** Shape of the runtime bits the shutdown handler needs. */
export interface ShutdownRuntime {
  on(signal: "SIGTERM" | "SIGINT", listener: () => void): unknown;
  once(signal: "SIGTERM" | "SIGINT", listener: () => void): unknown;
  exit(code?: number): never;
}

type ServerLike = {
  close(callback?: (err?: Error) => void): void;
  closeIdleConnections?: () => void;
  closeAllConnections?: () => void;
};

interface ShutdownDeps {
  timeoutMs?: number;
  setTimeoutFn?: (cb: () => void, ms: number) => unknown;
  clearTimeoutFn?: (handle: unknown) => void;
  exitFn?: (code?: number) => never;
}

function flushQuietly(store: TrainStore): void {
  try {
    store.persist();
  } catch {
    // Flush is best-effort; exiting must not hang on a bad disk.
  }
}

/**
 * Wire SIGTERM/SIGINT graceful shutdown for `server` + `store`.
 *
 * First signal: flush the persisted store, stop accepting new connections
 * (server.close()), and drop idle keep-alive sockets so `close()` can
 * finish promptly. A second signal while draining forces an immediate
 * exit. If `close()` has not finished within `timeoutMs`, force exit
 * instead of hanging forever. Returns the installed listener for tests.
 *
 * `runtime` / `deps` default to the real process/timers/exit so this can
 * be driven directly in unit tests; the entry point uses the defaults.
 */
export function installShutdownHandlers(
  server: Server,
  store: TrainStore,
  runtime: ShutdownRuntime = process as unknown as ShutdownRuntime,
  deps: ShutdownDeps = {},
): () => void {
  const timeoutMs = deps.timeoutMs ?? DEFAULT_SHUTDOWN_TIMEOUT_MS;
  const setTimeoutFn =
    deps.setTimeoutFn ??
    ((cb: () => void, ms: number) => setTimeout(cb, ms));
  const clearTimeoutFn =
    deps.clearTimeoutFn ??
    ((handle: unknown) => clearTimeout(handle as ReturnType<typeof setTimeout>));
  const exitFn = deps.exitFn ?? ((code?: number) => process.exit(code));

  let shuttingDown = false;
  let timer: unknown;

  const forceExit = (): void => {
    exitFn(0);
  };

  const onSignal = (): void => {
    if (shuttingDown) {
      // Second signal during a drain: do not wait for the timer.
      forceExit();
      return;
    }
    shuttingDown = true;

    flushQuietly(store);

    const srv = server as unknown as ServerLike;
    try {
      srv.closeIdleConnections?.();
    } catch {
      // Keep going; the force-exit timer below is the backstop.
    }
    try {
      srv.close(() => {
        if (timer !== undefined) clearTimeoutFn(timer);
        timer = undefined;
        exitFn(0);
      });
    } catch {
      // Already closed / not listening: flush already happened, just exit.
      exitFn(0);
      return;
    }

    // Backstop: don't hang forever on a socket that never drains.
    timer = setTimeoutFn(() => {
      try {
        srv.closeAllConnections?.();
      } catch {
        // Force exit regardless.
      }
      exitFn(0);
    }, timeoutMs);
  };

  runtime.once("SIGTERM", onSignal);
  runtime.once("SIGINT", onSignal);
  return onSignal;
}
