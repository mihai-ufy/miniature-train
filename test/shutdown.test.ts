import { test, afterEach } from "node:test";
import assert from "node:assert";
import type { Server } from "node:http";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawn } from "node:child_process";
import { installShutdownHandlers, DEFAULT_SHUTDOWN_TIMEOUT_MS } from "../src/shutdown.ts";
import { createServer } from "../src/server.ts";
import { createStore, type TrainStore } from "../src/store.ts";

const tempDirs: string[] = [];

function tempDataFile(): string {
  const dir = mkdtempSync(join(tmpdir(), "miniature-train-shutdown-"));
  tempDirs.push(dir);
  return join(dir, "data.json");
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

const validTrain = {
  name: "Coastal Express",
  from: "Portsmouth",
  to: "Brighton",
  departsAt: "2026-01-01T09:00:00Z",
};

/** Fake signal runtime: records once() listeners; exit is injected separately. */
function fakeRuntime() {
  const listeners = new Map<string, Array<() => void>>();
  const register = (signal: "SIGTERM" | "SIGINT", listener: () => void): unknown => {
    const arr = listeners.get(signal) ?? [];
    arr.push(listener);
    listeners.set(signal, arr);
    return undefined;
  };
  const runtime = {
    on: register,
    once: register,
    exit(_code?: number): never {
      throw new Error("fake runtime exit must not be called directly");
    },
  };
  return { runtime, listeners };
}

/** Server stub recording close() usage; its callback fires only when told. */
function fakeServer() {
  const calls: Record<string, number> = {
    close: 0,
    closeIdleConnections: 0,
    closeAllConnections: 0,
  };
  let closeCallback: ((err?: Error) => void) | undefined;
  return {
    calls,
    server: {
      close(callback?: (err?: Error) => void): void {
        calls.close += 1;
        closeCallback = callback;
      },
      closeIdleConnections(): void {
        calls.closeIdleConnections += 1;
      },
      closeAllConnections(): void {
        calls.closeAllConnections += 1;
      },
    } as unknown as Server,
    completeClose(): void {
      closeCallback?.();
    },
  };
}

/** Real file-backed store with persist() wrapped to count invocations. */
function countingStore(file: string): { store: TrainStore; persistCalls: () => number } {
  const store = createStore(file);
  const original = store.persist.bind(store);
  let count = 0;
  (store as unknown as { persist: () => void }).persist = () => {
    count += 1;
    original();
  };
  return { store, persistCalls: () => count };
}

test("installShutdownHandlers registers SIGTERM and SIGINT listeners", () => {
  const { runtime, listeners } = fakeRuntime();
  installShutdownHandlers(fakeServer().server, countingStore(tempDataFile()).store, runtime, {
    exitFn: () => undefined,
  });
  assert.strictEqual((listeners.get("SIGTERM") ?? []).length, 1);
  assert.strictEqual((listeners.get("SIGINT") ?? []).length, 1);
});

test("first signal flushes the store and closes the server, then exits when drained", () => {
  const { runtime, listeners } = fakeRuntime();
  const fake = fakeServer();
  const { store, persistCalls } = countingStore(tempDataFile());
  const exits: Array<number | undefined> = [];
  const cleared: unknown[] = [];
  let timerCallback: (() => void) | undefined;

  installShutdownHandlers(fake.server, store, runtime, {
    setTimeoutFn: (cb) => {
      timerCallback = cb;
      return { id: "timer" };
    },
    clearTimeoutFn: (handle) => cleared.push(handle),
    exitFn: (code) => {
      exits.push(code);
    },
  });

  assert.strictEqual(persistCalls(), 0);
  assert.strictEqual(fake.calls.close, 0);

  const [onSignal] = listeners.get("SIGTERM") ?? [];
  assert.ok(onSignal);
  onSignal();

  // Flush + close + idle cleanup happen synchronously on the signal;
  // no exit yet because the server has not finished draining.
  assert.strictEqual(persistCalls(), 1);
  assert.strictEqual(fake.calls.close, 1);
  assert.strictEqual(fake.calls.closeIdleConnections, 1);
  assert.deepStrictEqual(exits, []);
  assert.ok(typeof timerCallback === "function", "force-exit timer should be armed");

  fake.completeClose();
  assert.deepStrictEqual(exits, [0]);
  assert.strictEqual(cleared.length, 1, "drain should cancel the force-exit timer");
});

test("SIGINT takes the same graceful path", () => {
  const { runtime, listeners } = fakeRuntime();
  const fake = fakeServer();
  const { store, persistCalls } = countingStore(tempDataFile());
  const exits: Array<number | undefined> = [];

  installShutdownHandlers(fake.server, store, runtime, {
    exitFn: (code) => {
      exits.push(code);
    },
  });
  const [onSigint] = listeners.get("SIGINT") ?? [];
  assert.ok(onSigint);
  onSigint();
  assert.strictEqual(persistCalls(), 1);
  assert.strictEqual(fake.calls.close, 1);
  fake.completeClose();
  assert.deepStrictEqual(exits, [0]);
});

test("a second signal during the drain forces an immediate exit", () => {
  const { runtime, listeners } = fakeRuntime();
  const fake = fakeServer();
  const { store } = countingStore(tempDataFile());
  const exits: Array<number | undefined> = [];

  installShutdownHandlers(fake.server, store, runtime, {
    exitFn: (code) => {
      exits.push(code);
    },
  });
  const [onSignal] = listeners.get("SIGTERM") ?? [];
  assert.ok(onSignal);
  onSignal();
  // Server never drains; the second signal must exit at once.
  assert.deepStrictEqual(exits, []);
  onSignal();
  assert.deepStrictEqual(exits, [0]);
  assert.strictEqual(fake.calls.close, 1, "server.close must run only once");
});

test("hung server forces exit after the shutdown timeout", () => {
  const { runtime, listeners } = fakeRuntime();
  const fake = fakeServer();
  const { store } = countingStore(tempDataFile());
  const exits: Array<number | undefined> = [];
  let timerCallback: (() => void) | undefined;
  let timerMs: number | undefined;

  installShutdownHandlers(fake.server, store, runtime, {
    timeoutMs: 1234,
    setTimeoutFn: (cb, ms) => {
      timerCallback = cb;
      timerMs = ms;
      return "timer-handle";
    },
    exitFn: (code) => {
      exits.push(code);
    },
  });
  const [onSignal] = listeners.get("SIGTERM") ?? [];
  assert.ok(onSignal);
  onSignal();
  assert.strictEqual(timerMs, 1234);
  assert.deepStrictEqual(exits, []);

  timerCallback?.();
  assert.strictEqual(fake.calls.closeAllConnections, 1);
  assert.deepStrictEqual(exits, [0]);
});

test("persist failure during shutdown does not prevent closing and exiting", () => {
  const { runtime, listeners } = fakeRuntime();
  const fake = fakeServer();
  const store = createStore(tempDataFile());
  (store as unknown as { persist: () => void }).persist = () => {
    throw new Error("disk full");
  };
  const exits: Array<number | undefined> = [];

  installShutdownHandlers(fake.server, store, runtime, {
    exitFn: (code) => {
      exits.push(code);
    },
  });
  const [onSignal] = listeners.get("SIGTERM") ?? [];
  assert.ok(onSignal);
  onSignal();
  assert.strictEqual(fake.calls.close, 1);
  fake.completeClose();
  assert.deepStrictEqual(exits, [0]);
});

test("default shutdown timeout is positive", () => {
  assert.ok(DEFAULT_SHUTDOWN_TIMEOUT_MS > 0);
});

test("real server: signal closes the listener and flushes persisted state", async () => {
  const file = tempDataFile();
  const store = createStore(file);
  store.create(validTrain);
  const server = createServer(store);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert.ok(address && typeof address === "object");
  const port = address.port;

  const { runtime, listeners } = fakeRuntime();
  let exitedCode: number | undefined;
  installShutdownHandlers(server, store, runtime, {
    exitFn: (code) => {
      exitedCode = code;
    },
  });
  const [onSignal] = listeners.get("SIGTERM") ?? [];
  assert.ok(onSignal);
  onSignal();

  // server.close() reports asynchronously; wait for the drain callback.
  const deadline = Date.now() + 5_000;
  while (exitedCode === undefined && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 10));
  }
  assert.strictEqual(exitedCode, 0);
  const saved = JSON.parse(readFileSync(file, "utf8")) as unknown[];
  assert.strictEqual(saved.length, 1);
  assert.ok(existsSync(file));
  await assert.rejects(fetch(`http://127.0.0.1:${port}/health`));
});

test("child process exits 0 on SIGTERM after flushing src/data.json", async () => {
  const realDataFile = new URL("../src/data.json", import.meta.url).pathname;
  rmSync(realDataFile, { force: true });
  const port = 39271;
  const child = spawn(process.execPath, ["src/index.ts"], {
    env: { ...process.env, PORT: String(port) },
    cwd: process.cwd(),
  });
  let output = "";
  child.stdout?.on("data", (d) => (output += String(d)));
  child.stderr?.on("data", (d) => (output += String(d)));

  const deadline = Date.now() + 10_000;
  let listening = false;
  while (Date.now() < deadline) {
    if (output.includes("listening on port")) {
      listening = true;
      break;
    }
    await new Promise((r) => setTimeout(r, 50));
  }
  assert.ok(listening, `server did not start; output: ${output}`);

  const created = await fetch(`http://127.0.0.1:${port}/trains`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(validTrain),
  });
  assert.strictEqual(created.status, 201);

  child.kill("SIGTERM");
  const code = await new Promise<number | null>((resolve) => {
    child.once("exit", (c) => resolve(c));
  });
  assert.strictEqual(code, 0, `child should exit 0 on SIGTERM; output: ${output}`);

  assert.ok(existsSync(realDataFile), "src/data.json should exist after shutdown");
  const saved = JSON.parse(readFileSync(realDataFile, "utf8")) as Record<string, unknown>[];
  assert.strictEqual(saved.length, 1);
  assert.strictEqual(saved[0].name, validTrain.name);
  rmSync(realDataFile, { force: true });
  rmSync(`${realDataFile}.tmp`, { force: true });
});
