import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert";
import type { Server } from "node:http";
import { createServer } from "../src/server.ts";
import { createStore } from "../src/store.ts";

let server: Server;
let base: string;

beforeEach(async () => {
  server = createServer(createStore());
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert.ok(address && typeof address === "object");
  base = `http://127.0.0.1:${address.port}`;
});

afterEach(async () => {
  await new Promise<void>((resolve, reject) =>
    server.close((err) => (err ? reject(err) : resolve())),
  );
});

test("GET /meta returns 200 with service and version", async () => {
  const res = await fetch(`${base}/meta`);
  assert.strictEqual(res.status, 200);
  const parsed = (await res.json()) as Record<string, unknown>;
  assert.deepStrictEqual(parsed, { service: "miniature-train", version: "1.0.0" });
});
