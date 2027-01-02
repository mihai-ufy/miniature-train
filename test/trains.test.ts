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

async function seedDateTrains(): Promise<void> {
  await createTrain({ ...validTrain, name: "Early", departsAt: "2026-01-01T08:00:00Z" }); // Portsmouth -> Brighton
  await createTrain({ ...validTrain, name: "Mid", to: "London", departsAt: "2026-01-01T09:00:00Z" }); // Portsmouth -> London
  await createTrain({ ...validTrain, name: "Late", from: "Brighton", to: "London", departsAt: "2026-01-01T10:00:00Z" }); // Brighton -> London
  await createTrain({ ...validTrain, name: "Latest", from: "Brighton", to: "Portsmouth", departsAt: "2026-01-01T11:00:00Z" }); // Brighton -> Portsmouth
}

test("GET /trains?departsAfter= returns only strictly later trains", async () => {
  await seedDateTrains();
  const { status, total, names } = await listNames("?departsAfter=2026-01-01T09:00:00Z");
  assert.strictEqual(status, 200);
  // Mid departs exactly at the bound and is excluded.
  assert.deepStrictEqual(names, ["Late", "Latest"]);
  assert.strictEqual(total, "2");

  const earlierBound = await listNames("?departsAfter=2026-01-01T08:00:00Z");
  assert.deepStrictEqual(earlierBound.names, ["Mid", "Late", "Latest"]);
  assert.strictEqual(earlierBound.total, "3");
});

test("GET /trains?departsBefore= returns only strictly earlier trains", async () => {
  await seedDateTrains();
  const { status, total, names } = await listNames("?departsBefore=2026-01-01T10:00:00Z");
  assert.strictEqual(status, 200);
  // Late departs exactly at the bound and is excluded.
  assert.deepStrictEqual(names, ["Early", "Mid"]);
  assert.strictEqual(total, "2");

  const laterBound = await listNames("?departsBefore=2026-01-01T11:00:00Z");
  assert.deepStrictEqual(laterBound.names, ["Early", "Mid", "Late"]);
  assert.strictEqual(laterBound.total, "3");
});

test("GET /trains?departsAfter=&departsBefore= returns only trains strictly inside the window", async () => {
  await seedDateTrains();
  const { status, total, names } = await listNames(
    "?departsAfter=2026-01-01T08:00:00Z&departsBefore=2026-01-01T11:00:00Z",
  );
  assert.strictEqual(status, 200);
  // Early and Latest depart exactly at the bounds and are excluded.
  assert.deepStrictEqual(names, ["Mid", "Late"]);
  assert.strictEqual(total, "2");

  const narrow = await listNames(
    "?departsAfter=2026-01-01T08:00:00Z&departsBefore=2026-01-01T10:00:00Z",
  );
  assert.deepStrictEqual(narrow.names, ["Mid"]);
  assert.strictEqual(narrow.total, "1");
});

test("GET /trains date bounds combine with from/to and archived filters", async () => {
  await seedDateTrains();
  await createTrain({
    ...validTrain,
    name: "Archived Latest",
    to: "London",
    departsAt: "2026-01-01T12:00:00Z",
    archived: true,
  });

  const fromCombo = await listNames("?departsAfter=2026-01-01T08:00:00Z&from=Brighton");
  assert.deepStrictEqual(fromCombo.names, ["Late", "Latest"]);
  assert.strictEqual(fromCombo.total, "2");

  const toCombo = await listNames("?departsBefore=2026-01-01T10:00:00Z&to=London");
  assert.deepStrictEqual(toCombo.names, ["Mid"]);
  assert.strictEqual(toCombo.total, "1");

  const archivedCombo = await listNames("?departsAfter=2026-01-01T11:00:00Z&archived=true");
  assert.deepStrictEqual(archivedCombo.names, ["Archived Latest"]);
  assert.strictEqual(archivedCombo.total, "1");

  const archivedExcludes = await listNames("?departsAfter=2026-01-01T08:00:00Z&archived=true");
  assert.deepStrictEqual(archivedExcludes.names, ["Archived Latest"]);
  assert.strictEqual(archivedExcludes.total, "1");
});

test("GET /trains date bounds are strict against a created train's own departsAt", async () => {
  const created = (await (await createTrain({
    ...validTrain,
    name: "Boundary",
    departsAt: "2026-02-02T12:00:00Z",
  })).json()) as Record<string, unknown>;
  const departsAt = created.departsAt as string;
  assert.strictEqual(departsAt, "2026-02-02T12:00:00Z");

  const minuteMs = 60_000;
  const oneBefore = new Date(Date.parse(departsAt) - minuteMs).toISOString();
  const oneAfter = new Date(Date.parse(departsAt) + minuteMs).toISOString();

  const afterExact = await listNames(`?departsAfter=${encodeURIComponent(departsAt)}`);
  assert.deepStrictEqual(afterExact.names, []);
  assert.strictEqual(afterExact.total, "0");

  const beforeExact = await listNames(`?departsBefore=${encodeURIComponent(departsAt)}`);
  assert.deepStrictEqual(beforeExact.names, []);
  assert.strictEqual(beforeExact.total, "0");

  const afterOneBefore = await listNames(`?departsAfter=${encodeURIComponent(oneBefore)}`);
  assert.deepStrictEqual(afterOneBefore.names, ["Boundary"]);
  assert.strictEqual(afterOneBefore.total, "1");

  const beforeOneAfter = await listNames(`?departsBefore=${encodeURIComponent(oneAfter)}`);
  assert.deepStrictEqual(beforeOneAfter.names, ["Boundary"]);
  assert.strictEqual(beforeOneAfter.total, "1");
});

test("GET /trains returns 400 for malformed departsAfter/departsBefore values", async () => {
  await createTrain(validTrain);
  for (const query of [
    "?departsAfter=not-a-date",
    "?departsBefore=not-a-date",
    "?departsAfter=",
    "?departsBefore=2026-13-45T99:99:99Z",
    "?departsAfter=not-a-date&departsBefore=2026-01-01T10:00:00Z",
  ]) {
    const res = await fetch(`${base}/trains${query}`);
    assert.strictEqual(res.status, 400, `expected 400 for ${query}`);
    const parsed = (await res.json()) as Record<string, unknown>;
    assert.strictEqual(typeof parsed.error, "string");
    assert.ok(!Array.isArray(parsed), `expected JSON error object, not a train array, for ${query}`);
  }
});

test("GET /trains paginates a date-filtered set with X-Total-Count as the filtered count", async () => {
  await seedDateTrains();
  // departsAfter=08:00 leaves Mid, Late, Latest (Early excluded).
  const firstPage = await listNames("?departsAfter=2026-01-01T08:00:00Z&limit=2");
  assert.strictEqual(firstPage.status, 200);
  assert.deepStrictEqual(firstPage.names, ["Mid", "Late"]);
  assert.strictEqual(firstPage.total, "3");

  const secondPage = await listNames("?departsAfter=2026-01-01T08:00:00Z&limit=2&offset=2");
  assert.deepStrictEqual(secondPage.names, ["Latest"]);
  assert.strictEqual(secondPage.total, "3");

  const windowPage = await listNames(
    "?departsAfter=2026-01-01T08:00:00Z&departsBefore=2026-01-01T11:00:00Z&limit=1&offset=1",
  );
  assert.deepStrictEqual(windowPage.names, ["Late"]);
  assert.strictEqual(windowPage.total, "2");
});

async function seedSearchTrains(): Promise<void> {
  await createTrain(validTrain); // Coastal Express: Portsmouth -> Brighton
  await createTrain({ ...validTrain, name: "Hill Line", from: "Brighton", to: "London" });
  await createTrain({ ...validTrain, name: "Direct", from: "Portsmouth", to: "London" });
  await createTrain({ ...validTrain, name: "Return", from: "Brighton", to: "Portsmouth" });
}

test("GET /trains?search= matches name, from, and to case-insensitively", async () => {
  await seedSearchTrains();

  // By name, in different cases.
  const byName = await listNames("?search=coastal");
  assert.strictEqual(byName.status, 200);
  assert.deepStrictEqual(byName.names, ["Coastal Express"]);
  assert.strictEqual(byName.total, "1");

  const byNameUpper = await listNames("?search=COASTAL");
  assert.deepStrictEqual(byNameUpper.names, ["Coastal Express"]);
  assert.strictEqual(byNameUpper.total, "1");

  const byNameMixed = await listNames("?search=HiLl");
  assert.deepStrictEqual(byNameMixed.names, ["Hill Line"]);
  assert.strictEqual(byNameMixed.total, "1");

  // By from: Portsmouth is the origin of Coastal Express and Direct,
  // and the destination of Return.
  const byFrom = await listNames("?search=portsmouth");
  assert.deepStrictEqual(byFrom.names, ["Coastal Express", "Direct", "Return"]);
  assert.strictEqual(byFrom.total, "3");

  const byFromUpper = await listNames("?search=PORTSMOUTH");
  assert.deepStrictEqual(byFromUpper.names, ["Coastal Express", "Direct", "Return"]);
  assert.strictEqual(byFromUpper.total, "3");

  // By to: London is the destination of Hill Line and Direct.
  const byTo = await listNames("?search=london");
  assert.deepStrictEqual(byTo.names, ["Hill Line", "Direct"]);
  assert.strictEqual(byTo.total, "2");

  // Substring (not exact) match on a station: "bright" hits Brighton
  // as both origin and destination.
  const bySubstring = await listNames("?search=bright");
  assert.deepStrictEqual(bySubstring.names, ["Coastal Express", "Hill Line", "Return"]);
  assert.strictEqual(bySubstring.total, "3");
});

test("GET /trains?search= with no match returns an empty list", async () => {
  await seedSearchTrains();
  const { status, total, names } = await listNames("?search=nowhereville");
  assert.strictEqual(status, 200);
  assert.deepStrictEqual(names, []);
  assert.strictEqual(total, "0");
});

test("GET /trains?search= combines with existing filters using AND", async () => {
  await seedSearchTrains();

  // "portsmouth" alone matches three trains; from=Brighton narrows it
  // to only the one that both matches the search and departs Brighton.
  const fromCombo = await listNames("?search=portsmouth&from=Brighton");
  assert.deepStrictEqual(fromCombo.names, ["Return"]);
  assert.strictEqual(fromCombo.total, "1");

  const toCombo = await listNames("?search=london&from=Brighton&to=London");
  assert.deepStrictEqual(toCombo.names, ["Hill Line"]);
  assert.strictEqual(toCombo.total, "1");

  // Archived: two trains match "coastal"; the archived flag selects one.
  await createTrain({ ...validTrain, name: "Old Coastal", archived: true });
  const archivedOnly = await listNames("?search=coastal&archived=true");
  assert.deepStrictEqual(archivedOnly.names, ["Old Coastal"]);
  assert.strictEqual(archivedOnly.total, "1");

  const unarchivedOnly = await listNames("?search=coastal&archived=false");
  assert.deepStrictEqual(unarchivedOnly.names, ["Coastal Express"]);
  assert.strictEqual(unarchivedOnly.total, "1");
});

test("GET /trains paginates the search-filtered set with a filtered X-Total-Count", async () => {
  await createTrain(validTrain); // Portsmouth -> Brighton (matches "port")
  await createTrain({ ...validTrain, name: "Direct", from: "Portsmouth", to: "London" }); // matches
  await createTrain({ ...validTrain, name: "Return", from: "Brighton", to: "Portsmouth" }); // matches
  await createTrain({ ...validTrain, name: "Portsmouth Shuttle", from: "Portsmouth", to: "York" }); // matches
  await createTrain({ ...validTrain, name: "Hill Line", from: "Brighton", to: "London" }); // no "port" substring

  const firstPage = await listNames("?search=port&limit=2");
  assert.strictEqual(firstPage.status, 200);
  assert.deepStrictEqual(firstPage.names, ["Coastal Express", "Direct"]);
  assert.strictEqual(firstPage.total, "4");

  const secondPage = await listNames("?search=port&limit=2&offset=2");
  assert.deepStrictEqual(secondPage.names, ["Return", "Portsmouth Shuttle"]);
  assert.strictEqual(secondPage.total, "4");

  const lastPage = await listNames("?search=port&limit=1&offset=3");
  assert.deepStrictEqual(lastPage.names, ["Portsmouth Shuttle"]);
  assert.strictEqual(lastPage.total, "4");

  // The unfiltered list still contains all five trains.
  const all = await listNames();
  assert.strictEqual(all.names.length, 5);
  assert.strictEqual(all.total, "5");
});

test("GET /stats returns the exact shape and values for mixed archived flags", async () => {
  const empty = await (await fetch(`${base}/stats`)).json() as Record<string, unknown>;
  assert.deepStrictEqual(empty, {
    service: "miniature-train",
    version: "1.0.0",
    uptime: empty.uptime,
    total: 0,
    archived: 0,
    distinct: 0,
  });
  assert.strictEqual(typeof empty.uptime, "number");
  assert.ok((empty.uptime as number) >= 0);

  await createTrain(validTrain); // Portsmouth -> Brighton, unarchived
  await createTrain({ ...validTrain, name: "Hill Line", from: "Brighton", to: "London", archived: true });
  await createTrain({ ...validTrain, name: "Direct", from: "Portsmouth", to: "London" }); // unarchived
  await createTrain({ ...validTrain, name: "Old Line", from: "Brighton", to: "York", archived: true });

  const res = await fetch(`${base}/stats`);
  assert.strictEqual(res.status, 200);
  const parsed = (await res.json()) as Record<string, unknown>;
  assert.deepStrictEqual(Object.keys(parsed).sort(), [
    "archived",
    "distinct",
    "service",
    "total",
    "uptime",
    "version",
  ]);
  assert.strictEqual(parsed.service, "miniature-train");
  assert.strictEqual(parsed.version, "1.0.0");
  assert.strictEqual(typeof parsed.uptime, "number");
  assert.ok((parsed.uptime as number) >= 0);
  assert.strictEqual(parsed.total, 4);
  assert.strictEqual(parsed.archived, 2);
  // Distinct `from` values over all trains: Portsmouth, Brighton.
  assert.strictEqual(parsed.distinct, 2);

  // Unfiltered: a query parameter does not change the counts.
  const filtered = (await (await fetch(`${base}/stats?from=Portsmouth`)).json()) as Record<string, unknown>;
  assert.strictEqual(filtered.total, 4);
  assert.strictEqual(filtered.archived, 2);
  assert.strictEqual(filtered.distinct, 2);
});

test("non-GET requests on /stats fall through to 404", async () => {
  for (const method of ["POST", "PUT", "DELETE", "PATCH"]) {
    const res = await fetch(`${base}/stats`, { method });
    assert.strictEqual(res.status, 404, `expected 404 for ${method} /stats`);
    const parsed = (await res.json()) as Record<string, unknown>;
    assert.strictEqual(typeof parsed.error, "string");
  }
});

test("GET /trains?sort=name returns trains in ascending name order", async () => {
  await createTrain({ ...validTrain, name: "Zebra Line" });
  await createTrain({ ...validTrain, name: "Alpha Express" });
  await createTrain({ ...validTrain, name: "Midway Train" });

  const { status, total, names } = await listNames("?sort=name");
  assert.strictEqual(status, 200);
  assert.deepStrictEqual(names, ["Alpha Express", "Midway Train", "Zebra Line"]);
  assert.strictEqual(total, "3");

  // Without sort, the existing insertion order is preserved.
  const unsorted = await listNames();
  assert.deepStrictEqual(unsorted.names, ["Zebra Line", "Alpha Express", "Midway Train"]);
  assert.strictEqual(unsorted.total, "3");
});

test("GET /trains?sort=departsAt returns trains in ascending departure-time order", async () => {
  await createTrain({ ...validTrain, name: "Late", departsAt: "2026-01-01T11:00:00Z" });
  await createTrain({ ...validTrain, name: "Early", departsAt: "2026-01-01T08:00:00Z" });
  await createTrain({ ...validTrain, name: "Mid", departsAt: "2026-01-01T09:30:00Z" });

  const { status, total, names } = await listNames("?sort=departsAt");
  assert.strictEqual(status, 200);
  assert.deepStrictEqual(names, ["Early", "Mid", "Late"]);
  assert.strictEqual(total, "3");
});

test("GET /trains returns 400 for an invalid sort value", async () => {
  await createTrain(validTrain);
  for (const value of ["NAME", "departures", "from", "to", "asc", ""]) {
    const res = await fetch(`${base}/trains?sort=${encodeURIComponent(value)}`);
    assert.strictEqual(res.status, 400, `expected 400 for sort=${value}`);
    const parsed = (await res.json()) as Record<string, unknown>;
    assert.strictEqual(typeof parsed.error, "string");
    assert.ok(!Array.isArray(parsed), `expected JSON error object, not a train array, for sort=${value}`);
  }
});

test("GET /trains paginates a sorted set with X-Total-Count as the filtered count", async () => {
  await createTrain({ ...validTrain, name: "Zebra Line", departsAt: "2026-01-01T11:00:00Z" });
  await createTrain({ ...validTrain, name: "Alpha Express", departsAt: "2026-01-01T08:00:00Z" });
  await createTrain({ ...validTrain, name: "Midway Train", departsAt: "2026-01-01T09:30:00Z" });
  await createTrain({ ...validTrain, name: "Excluded", from: "Brighton", to: "York", departsAt: "2026-01-01T07:00:00Z" });

  // Sort is applied after the from=Portsmouth filter and before the
  // limit/offset slice, so the excluded train never enters the count.
  const firstPage = await listNames("?from=Portsmouth&sort=name&limit=2");
  assert.strictEqual(firstPage.status, 200);
  assert.deepStrictEqual(firstPage.names, ["Alpha Express", "Midway Train"]);
  assert.strictEqual(firstPage.total, "3");

  const secondPage = await listNames("?from=Portsmouth&sort=name&limit=2&offset=2");
  assert.deepStrictEqual(secondPage.names, ["Zebra Line"]);
  assert.strictEqual(secondPage.total, "3");

  const byDeparture = await listNames("?from=Portsmouth&sort=departsAt&limit=2&offset=1");
  assert.deepStrictEqual(byDeparture.names, ["Midway Train", "Zebra Line"]);
  assert.strictEqual(byDeparture.total, "3");
});

async function patchTrain(id: string, body: unknown, raw?: string) {
  return fetch(`${base}/trains/${id}`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: raw ?? JSON.stringify(body),
  });
}

test("PATCH /trains/:id with archived true returns 200 and only changes the flag", async () => {
  const created = (await (await createTrain(validTrain)).json()) as Record<string, unknown>;
  const res = await patchTrain(created.id as string, { archived: true });
  assert.strictEqual(res.status, 200);
  const updated = (await res.json()) as Record<string, unknown>;
  assert.strictEqual(updated.id, created.id);
  assert.strictEqual(updated.archived, true);
  // Every other field untouched.
  assert.deepStrictEqual(updated, { ...created, archived: true });

  const fetched = (await (await fetch(`${base}/trains/${created.id as string}`)).json()) as Record<string, unknown>;
  assert.deepStrictEqual(fetched, updated);
});

test("PATCH /trains/:id with archived false returns 200 and only changes the flag", async () => {
  const created = (await (await createTrain({ ...validTrain, archived: true })).json()) as Record<string, unknown>;
  assert.strictEqual(created.archived, true);
  const res = await patchTrain(created.id as string, { archived: false });
  assert.strictEqual(res.status, 200);
  const updated = (await res.json()) as Record<string, unknown>;
  assert.strictEqual(updated.archived, false);
  assert.deepStrictEqual(updated, { ...created, archived: false });

  const fetched = (await (await fetch(`${base}/trains/${created.id as string}`)).json()) as Record<string, unknown>;
  assert.deepStrictEqual(fetched, updated);
});

test("PATCH /trains/:id returns 400 for a non-boolean archived value", async () => {
  const created = (await (await createTrain(validTrain)).json()) as Record<string, unknown>;
  for (const archived of ["true", "false", 1, 0, null, {}, []]) {
    const res = await patchTrain(created.id as string, { archived });
    assert.strictEqual(res.status, 400, `expected 400 for archived=${JSON.stringify(archived)}`);
    const parsed = (await res.json()) as Record<string, unknown>;
    assert.strictEqual(typeof parsed.error, "string");
  }
  // Missing archived.
  const missing = await patchTrain(created.id as string, {});
  assert.strictEqual(missing.status, 400);
  assert.strictEqual(typeof ((await missing.json()) as Record<string, unknown>).error, "string");

  // Non-object / malformed bodies.
  for (const raw of ["{not json", "[true]", '"true"', "42", ""]) {
    const res = await patchTrain(created.id as string, null, raw);
    assert.strictEqual(res.status, 400, `expected 400 for body ${JSON.stringify(raw)}`);
    const parsed = (await res.json()) as Record<string, unknown>;
    assert.strictEqual(typeof parsed.error, "string");
  }
  // The stored train is unchanged.
  const fetched = (await (await fetch(`${base}/trains/${created.id as string}`)).json()) as Record<string, unknown>;
  assert.deepStrictEqual(fetched, created);
});

test("PATCH /trains/:id returns 404 for an unknown id with a valid body", async () => {
  const res = await patchTrain("does-not-exist", { archived: true });
  assert.strictEqual(res.status, 404);
  const parsed = (await res.json()) as Record<string, unknown>;
  assert.strictEqual(typeof parsed.error, "string");
});

async function seedDepartsOnTrains(): Promise<void> {
  // All on 2026-01-01 UTC except the offset-trap one, which is
  // 2025-12-31T23:30:00Z == 2026-01-01T01:30:00+02:00 (local Jan 1,
  // UTC Dec 31) and the next-day one.
  await createTrain({ ...validTrain, name: "Early", departsAt: "2026-01-01T00:30:00Z" });
  await createTrain({ ...validTrain, name: "Mid", to: "London", departsAt: "2026-01-01T09:00:00Z" });
  await createTrain({ ...validTrain, name: "Late", from: "Brighton", to: "London", departsAt: "2026-01-01T23:59:59Z" });
  await createTrain({ ...validTrain, name: "Next Day", from: "Brighton", to: "Portsmouth", departsAt: "2026-01-02T00:00:00Z" });
  await createTrain({ ...validTrain, name: "Offset Trap", departsAt: "2026-01-01T01:30:00+02:00" });
  await createTrain({ ...validTrain, name: "Previous Day", departsAt: "2025-12-31T12:00:00Z" });
}

test("GET /trains?departsOn= returns only trains on that UTC calendar date", async () => {
  await seedDepartsOnTrains();
  const { status, total, names } = await listNames("?departsOn=2026-01-01");
  assert.strictEqual(status, 200);
  assert.deepStrictEqual(names, ["Early", "Mid", "Late"]);
  assert.strictEqual(total, "3");

  // The offset-trap train is on 2025-12-31 in UTC, not 2026-01-01.
  const prev = await listNames("?departsOn=2025-12-31");
  assert.deepStrictEqual(prev.names, ["Offset Trap", "Previous Day"]);
  assert.strictEqual(prev.total, "2");

  const next = await listNames("?departsOn=2026-01-02");
  assert.deepStrictEqual(next.names, ["Next Day"]);
  assert.strictEqual(next.total, "1");

  const empty = await listNames("?departsOn=2026-01-03");
  assert.deepStrictEqual(empty.names, []);
  assert.strictEqual(empty.total, "0");
});

test("GET /trains?departsOn= combines with from/to and applies before pagination", async () => {
  await seedDepartsOnTrains();

  const fromCombo = await listNames("?departsOn=2026-01-01&from=Brighton");
  assert.deepStrictEqual(fromCombo.names, ["Late"]);
  assert.strictEqual(fromCombo.total, "1");

  const toCombo = await listNames("?departsOn=2026-01-01&to=London");
  assert.deepStrictEqual(toCombo.names, ["Mid", "Late"]);
  assert.strictEqual(toCombo.total, "2");

  const both = await listNames("?departsOn=2026-01-01&from=Portsmouth&to=London");
  assert.deepStrictEqual(both.names, ["Mid"]);
  assert.strictEqual(both.total, "1");

  // X-Total-Count is the filtered count, before the limit/offset slice.
  const firstPage = await listNames("?departsOn=2026-01-01&limit=2");
  assert.deepStrictEqual(firstPage.names, ["Early", "Mid"]);
  assert.strictEqual(firstPage.total, "3");
  const secondPage = await listNames("?departsOn=2026-01-01&limit=2&offset=2");
  assert.deepStrictEqual(secondPage.names, ["Late"]);
  assert.strictEqual(secondPage.total, "3");
});

test("GET /trains returns 400 for a malformed departsOn value", async () => {
  await createTrain(validTrain);
  for (const value of ["not-a-date", "2026-13-01", "2026-02-30", "2026-1-01", "2026-01-1", "2026/01/01", "", "2026-01-01T09:00:00Z", "2026-01-01 09:00"]) {
    const res = await fetch(`${base}/trains?departsOn=${encodeURIComponent(value)}`);
    assert.strictEqual(res.status, 400, `expected 400 for departsOn=${JSON.stringify(value)}`);
    const parsed = (await res.json()) as Record<string, unknown>;
    assert.strictEqual(typeof parsed.error, "string");
    assert.ok(!Array.isArray(parsed), `expected JSON error object, not a train array, for departsOn=${value}`);
  }
});
