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

async function createTrain(body: Record<string, unknown>) {
  const res = await fetch(`${base}/trains`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  return res;
}

const validTrain = {
  name: "Coastal Express",
  from: "Portsmouth",
  to: "Brighton",
  departsAt: "2026-01-01T09:00:00Z",
};

test("POST /trains returns 201 and the created train with an id", async () => {
  const res = await createTrain(validTrain);
  assert.strictEqual(res.status, 201);
  const train = (await res.json()) as Record<string, unknown>;
  assert.strictEqual(train.name, validTrain.name);
  assert.strictEqual(train.from, validTrain.from);
  assert.strictEqual(train.to, validTrain.to);
  assert.strictEqual(train.departsAt, validTrain.departsAt);
  assert.strictEqual(typeof train.id, "string");
  assert.ok((train.id as string).length > 0);
});

test("GET /trains lists created trains and GET /trains/:id returns one", async () => {
  const created = (await (await createTrain(validTrain)).json()) as Record<string, unknown>;
  await createTrain({ ...validTrain, name: "Hill Line", from: "Brighton", to: "London" });

  const listRes = await fetch(`${base}/trains`);
  assert.strictEqual(listRes.status, 200);
  const list = (await listRes.json()) as unknown[];
  assert.strictEqual(list.length, 2);

  const oneRes = await fetch(`${base}/trains/${created.id}`);
  assert.strictEqual(oneRes.status, 200);
  const one = (await oneRes.json()) as Record<string, unknown>;
  assert.strictEqual(one.id, created.id);
  assert.strictEqual(one.name, validTrain.name);
});

test("GET /stations returns the distinct set of from and to values", async () => {
  await createTrain(validTrain);
  await createTrain({ ...validTrain, name: "Hill Line", from: "Brighton", to: "London" });
  await createTrain({ ...validTrain, name: "Return", from: "Brighton", to: "Portsmouth" });

  const res = await fetch(`${base}/stations`);
  assert.strictEqual(res.status, 200);
  const stations = (await res.json()) as string[];
  assert.deepStrictEqual(new Set(stations), new Set(["Portsmouth", "Brighton", "London"]));
  assert.strictEqual(stations.length, 3, "stations must be distinct");
});

test("POST /trains returns 400 on invalid input", async () => {
  const invalidBodies: Record<string, unknown>[] = [
    {},
    { name: "X", from: "A", to: "B" }, // missing departsAt
    { name: "", from: "A", to: "B", departsAt: "T" }, // empty name
    { name: "   ", from: "A", to: "B", departsAt: "T" }, // whitespace-only name
    { name: "X", from: "A", to: "B", departsAt: 123 }, // non-string departsAt
    { name: "X", from: null, to: "B", departsAt: "T" }, // null from
    { name: "X", from: "A", to: "B", departsAt: "" }, // empty departsAt
  ];
  for (const body of invalidBodies) {
    const res = await createTrain(body);
    assert.strictEqual(res.status, 400, `expected 400 for ${JSON.stringify(body)}`);
    const parsed = (await res.json()) as Record<string, unknown>;
    assert.strictEqual(typeof parsed.error, "string");
  }

  const malformed = await fetch(`${base}/trains`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{not json",
  });
  assert.strictEqual(malformed.status, 400);

  // Nothing should have been stored.
  const list = (await (await fetch(`${base}/trains`)).json()) as unknown[];
  assert.deepStrictEqual(list, []);
});

test("GET /trains/:id returns 404 on unknown id", async () => {
  const res = await fetch(`${base}/trains/does-not-exist`);
  assert.strictEqual(res.status, 404);
  const parsed = (await res.json()) as Record<string, unknown>;
  assert.strictEqual(typeof parsed.error, "string");
});

test("GET /health returns 200 JSON", async () => {
  const res = await fetch(`${base}/health`);
  assert.strictEqual(res.status, 200);
  const parsed = (await res.json()) as Record<string, unknown>;
  assert.ok(parsed.status === "ok" || parsed.ok === true, `unexpected health body: ${JSON.stringify(parsed)}`);
});

test("unknown routes return 404 JSON", async () => {
  const res = await fetch(`${base}/nope`);
  assert.strictEqual(res.status, 404);
});
