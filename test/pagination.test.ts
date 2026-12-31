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

const names = ["Alpha", "Bravo", "Charlie", "Delta", "Echo"];

async function seed(count: number): Promise<void> {
  for (let i = 0; i < count; i++) {
    const res = await fetch(`${base}/trains`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        name: names[i],
        from: "Portsmouth",
        to: "Brighton",
        departsAt: "2026-01-01T09:00:00Z",
      }),
    });
    assert.strictEqual(res.status, 201);
  }
}

async function list(query = ""): Promise<{ status: number; total: string | null; body: unknown }> {
  const res = await fetch(`${base}/trains${query}`);
  return { status: res.status, total: res.headers.get("x-total-count"), body: await res.json() };
}

function namesOf(body: unknown): string[] {
  assert.ok(Array.isArray(body), "GET /trains body must remain a plain array");
  return (body as Record<string, unknown>[]).map((t) => t.name as string);
}

test("GET /trains without pagination returns all trains and X-Total-Count", async () => {
  await seed(5);
  const { status, total, body } = await list();
  assert.strictEqual(status, 200);
  assert.deepStrictEqual(namesOf(body), names);
  assert.strictEqual(total, "5");
});

test("GET /trains?limit= honours the limit and reports the pre-pagination total", async () => {
  await seed(5);
  const { status, total, body } = await list("?limit=2");
  assert.strictEqual(status, 200);
  assert.deepStrictEqual(namesOf(body), ["Alpha", "Bravo"]);
  assert.strictEqual(total, "5");
});

test("GET /trains?offset= skips leading trains and reports the total", async () => {
  await seed(5);
  const { status, total, body } = await list("?offset=3");
  assert.strictEqual(status, 200);
  assert.deepStrictEqual(namesOf(body), ["Delta", "Echo"]);
  assert.strictEqual(total, "5");
});

test("GET /trains?limit=&offset= returns the requested window", async () => {
  await seed(5);
  const first = await list("?limit=2&offset=0");
  assert.deepStrictEqual(namesOf(first.body), ["Alpha", "Bravo"]);
  assert.strictEqual(first.total, "5");

  const second = await list("?limit=2&offset=2");
  assert.deepStrictEqual(namesOf(second.body), ["Charlie", "Delta"]);
  assert.strictEqual(second.total, "5");

  const tail = await list("?limit=2&offset=4");
  assert.deepStrictEqual(namesOf(tail.body), ["Echo"]);
  assert.strictEqual(tail.total, "5");
});

test("GET /trains with limit=0 returns an empty page but the real total", async () => {
  await seed(3);
  const { status, total, body } = await list("?limit=0");
  assert.strictEqual(status, 200);
  assert.deepStrictEqual(body, []);
  assert.strictEqual(total, "3");
});

test("GET /trains with offset beyond the end returns an empty page and the total", async () => {
  await seed(2);
  const { status, total, body } = await list("?offset=99");
  assert.strictEqual(status, 200);
  assert.deepStrictEqual(body, []);
  assert.strictEqual(total, "2");
});

test("GET /trains with a limit larger than the total returns everything", async () => {
  await seed(2);
  const { total, body } = await list("?limit=100");
  assert.deepStrictEqual(namesOf(body), ["Alpha", "Bravo"]);
  assert.strictEqual(total, "2");
});

test("GET /trains rejects malformed limit/offset values with 400 JSON", async () => {
  await seed(2);
  const badQueries = [
    "?limit=-1",
    "?limit=1.5",
    "?limit=abc",
    "?limit=",
    "?offset=-1",
    "?offset=2.5",
    "?offset=xyz",
    "?offset=",
    "?limit=1&offset=-3",
  ];
  for (const query of badQueries) {
    const res = await fetch(`${base}/trains${query}`);
    assert.strictEqual(res.status, 400, `expected 400 for ${query}`);
    const parsed = (await res.json()) as Record<string, unknown>;
    assert.strictEqual(typeof parsed.error, "string");
  }
});

test("GET /trains?limit= on an empty store returns [] with X-Total-Count 0", async () => {
  const { status, total, body } = await list("?limit=2");
  assert.strictEqual(status, 200);
  assert.deepStrictEqual(body, []);
  assert.strictEqual(total, "0");
});
