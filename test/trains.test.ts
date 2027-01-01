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
async function seedFilterTrains(): Promise<void> {
  await createTrain(validTrain); // Portsmouth -> Brighton
  await createTrain({ ...validTrain, name: "Hill Line", from: "Brighton", to: "London" });
  await createTrain({ ...validTrain, name: "Direct", from: "Portsmouth", to: "London" });
  await createTrain({ ...validTrain, name: "Return", from: "Brighton", to: "Portsmouth" });
}

async function listNames(query = ""): Promise<{ status: number; total: string | null; names: string[] }> {
  const res = await fetch(`${base}/trains${query}`);
  const body = (await res.json()) as Record<string, unknown>[];
  return {
    status: res.status,
    total: res.headers.get("x-total-count"),
    names: body.map((t) => t.name as string),
  };
}

test("GET /health returns count and uptime fields reflecting stored trains", async () => {
  const empty = await (await fetch(`${base}/health`)).json() as Record<string, unknown>;
  assert.strictEqual(empty.status, "ok");
  assert.strictEqual(empty.ok, true);
  assert.strictEqual(empty.count, 0);
  assert.strictEqual(typeof empty.uptime, "number");
  assert.ok((empty.uptime as number) >= 0);

  await createTrain(validTrain);
  await createTrain({ ...validTrain, name: "Hill Line", from: "Brighton", to: "London" });

  const res = await fetch(`${base}/health`);
  assert.strictEqual(res.status, 200);
  const parsed = (await res.json()) as Record<string, unknown>;
  assert.strictEqual(parsed.status, "ok");
  assert.strictEqual(parsed.ok, true);
  assert.strictEqual(parsed.count, 2);
  assert.strictEqual(typeof parsed.uptime, "number");
  assert.ok((parsed.uptime as number) >= 0);
});

test("GET /trains?from= filters by departure station only", async () => {
  await seedFilterTrains();
  const { status, total, names } = await listNames("?from=Portsmouth");
  assert.strictEqual(status, 200);
  assert.deepStrictEqual(names, ["Coastal Express", "Direct"]);
  assert.strictEqual(total, "2");
});

test("GET /trains?to= filters by arrival station only", async () => {
  await seedFilterTrains();
  const { status, total, names } = await listNames("?to=London");
  assert.strictEqual(status, 200);
  assert.deepStrictEqual(names, ["Hill Line", "Direct"]);
  assert.strictEqual(total, "2");
});

test("GET /trains?from=&to= combines filters with AND", async () => {
  await seedFilterTrains();
  const { status, total, names } = await listNames("?from=Portsmouth&to=London");
  assert.strictEqual(status, 200);
  assert.deepStrictEqual(names, ["Direct"]);
  assert.strictEqual(total, "1");

  const other = await listNames("?from=Brighton&to=London");
  assert.deepStrictEqual(other.names, ["Hill Line"]);
  assert.strictEqual(other.total, "1");
});

test("GET /trains with a no-match filter returns empty with X-Total-Count 0", async () => {
  await seedFilterTrains();
  const { status, total, names } = await listNames("?from=Nowhere");
  assert.strictEqual(status, 200);
  assert.deepStrictEqual(names, []);
  assert.strictEqual(total, "0");

  // Exact match: different case does not match.
  const caseSensitive = await listNames("?from=portsmouth");
  assert.deepStrictEqual(caseSensitive.names, []);
  assert.strictEqual(caseSensitive.total, "0");

  const noCombined = await listNames("?from=Portsmouth&to=Nowhere");
  assert.deepStrictEqual(noCombined.names, []);
  assert.strictEqual(noCombined.total, "0");
});

test("GET /trains filters compose with limit/offset pagination", async () => {
  await seedFilterTrains();
  const page = await listNames("?from=Portsmouth&limit=1&offset=1");
  assert.strictEqual(page.status, 200);
  assert.deepStrictEqual(page.names, ["Direct"]);
  assert.strictEqual(page.total, "2");

  const first = await listNames("?from=Portsmouth&limit=1");
  assert.deepStrictEqual(first.names, ["Coastal Express"]);
  assert.strictEqual(first.total, "2");
});

test("DELETE /trains/:id returns 204 with no body and subsequent GET returns 404", async () => {
  const created = (await (await createTrain(validTrain)).json()) as Record<string, unknown>;

  const res = await fetch(`${base}/trains/${created.id as string}`, { method: "DELETE" });
  assert.strictEqual(res.status, 204);
  assert.strictEqual(await res.text(), "");

  const after = await fetch(`${base}/trains/${created.id as string}`);
  assert.strictEqual(after.status, 404);

  // Deleting again is now an unknown id.
  const again = await fetch(`${base}/trains/${created.id as string}`, { method: "DELETE" });
  assert.strictEqual(again.status, 404);
});

test("DELETE /trains/:id returns 404 on unknown id", async () => {
  const res = await fetch(`${base}/trains/does-not-exist`, { method: "DELETE" });
  assert.strictEqual(res.status, 404);
  const parsed = (await res.json()) as Record<string, unknown>;
  assert.strictEqual(typeof parsed.error, "string");
});

test("other endpoints still work after DELETE /trains/:id", async () => {
  const created = (await (await createTrain(validTrain)).json()) as Record<string, unknown>;
  await createTrain({ ...validTrain, name: "Hill Line", from: "Brighton", to: "London" });

  const del = await fetch(`${base}/trains/${created.id as string}`, { method: "DELETE" });
  assert.strictEqual(del.status, 204);
  assert.strictEqual(await del.text(), "");

  const listRes = await fetch(`${base}/trains`);
  assert.strictEqual(listRes.status, 200);
  const list = (await listRes.json()) as Record<string, unknown>[];
  assert.strictEqual(list.length, 1);
  assert.strictEqual(list[0].name, "Hill Line");

  const health = await fetch(`${base}/health`);
  assert.strictEqual(health.status, 200);
  const parsed = (await health.json()) as Record<string, unknown>;
  assert.strictEqual(parsed.status, "ok");
  assert.strictEqual(parsed.count, 1);
});

test("POST /trains returns 400 for each field over 200 characters", async () => {
  for (const field of ["name", "from", "to", "departsAt"] as const) {
    const res = await createTrain({ ...validTrain, [field]: "x".repeat(201) });
    assert.strictEqual(res.status, 400, `expected 400 for ${field} with 201 characters`);
    const parsed = (await res.json()) as Record<string, unknown>;
    assert.strictEqual(typeof parsed.error, "string");
  }
  const list = (await (await fetch(`${base}/trains`)).json()) as unknown[];
  assert.deepStrictEqual(list, []);
});

test("POST /trains returns 201 for each field of exactly 200 characters", async () => {
  for (const field of ["name", "from", "to", "departsAt"] as const) {
    const res = await createTrain({ ...validTrain, [field]: "x".repeat(200) });
    assert.strictEqual(res.status, 201, `expected 201 for ${field} with 200 characters`);
    const train = (await res.json()) as Record<string, unknown>;
    assert.strictEqual(train[field], "x".repeat(200));
  }
});

test("POST /trains defaults archived to false and accepts an explicit boolean", async () => {
  const defaulted = (await (await createTrain(validTrain)).json()) as Record<string, unknown>;
  assert.strictEqual(defaulted.archived, false);

  const archived = (await (
    await createTrain({ ...validTrain, name: "Old Line", archived: true })
  ).json()) as Record<string, unknown>;
  assert.strictEqual(archived.archived, true);

  const explicitFalse = (await (
    await createTrain({ ...validTrain, name: "New Line", archived: false })
  ).json()) as Record<string, unknown>;
  assert.strictEqual(explicitFalse.archived, false);
});

test("POST /trains returns 400 for a non-boolean archived flag and stores nothing", async () => {
  for (const archived of ["true", 1, 0, null, {}, []]) {
    const res = await createTrain({ ...validTrain, archived });
    assert.strictEqual(res.status, 400, `expected 400 for archived=${JSON.stringify(archived)}`);
    const parsed = (await res.json()) as Record<string, unknown>;
    assert.strictEqual(typeof parsed.error, "string");
  }
  const list = (await (await fetch(`${base}/trains`)).json()) as unknown[];
  assert.deepStrictEqual(list, []);
});

test("GET /trains?archived=true returns only archived trains", async () => {
  await createTrain(validTrain);
  await createTrain({ ...validTrain, name: "Old Line", archived: true });
  await createTrain({ ...validTrain, name: "Older Line", from: "London", to: "York", archived: true });

  const { status, total, names } = await listNames("?archived=true");
  assert.strictEqual(status, 200);
  assert.deepStrictEqual(names, ["Old Line", "Older Line"]);
  assert.strictEqual(total, "2");
});

test("GET /trains?archived=false returns only unarchived trains", async () => {
  await createTrain(validTrain);
  await createTrain({ ...validTrain, name: "Old Line", archived: true });
  await createTrain({ ...validTrain, name: "Hill Line", from: "Brighton", to: "London" });

  const { status, total, names } = await listNames("?archived=false");
  assert.strictEqual(status, 200);
  assert.deepStrictEqual(names, ["Coastal Express", "Hill Line"]);
  assert.strictEqual(total, "2");
});

test("GET /trains?archived= combines with from/to and pagination", async () => {
  await createTrain(validTrain); // Portsmouth -> Brighton, unarchived
  await createTrain({ ...validTrain, name: "Old Portsmouth", archived: true });
  await createTrain({ ...validTrain, name: "Old Brighton", from: "Brighton", to: "London", archived: true });
  await createTrain({ ...validTrain, name: "Hill Line", from: "Brighton", to: "London" });

  const combined = await listNames("?archived=true&from=Portsmouth");
  assert.deepStrictEqual(combined.names, ["Old Portsmouth"]);
  assert.strictEqual(combined.total, "1");

  const paged = await listNames("?archived=true&limit=1&offset=1");
  assert.deepStrictEqual(paged.names, ["Old Brighton"]);
  assert.strictEqual(paged.total, "2");

  // Without the archived filter, all four trains are still listed.
  const all = await listNames();
  assert.strictEqual(all.names.length, 4);
  assert.strictEqual(all.total, "4");
});

test("GET /trains returns 400 for a non-boolean archived query value", async () => {
  await createTrain(validTrain);
  for (const value of ["yes", "1", "TRUE", "", "0"]) {
    const res = await fetch(`${base}/trains?archived=${value}`);
    assert.strictEqual(res.status, 400, `expected 400 for archived=${value}`);
    const parsed = (await res.json()) as Record<string, unknown>;
    assert.strictEqual(typeof parsed.error, "string");
  }
});
