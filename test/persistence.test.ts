import { test, afterEach } from "node:test";
import assert from "node:assert";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createStore, DEFAULT_DATA_FILE } from "../src/store.ts";

const tempDirs: string[] = [];

function tempDataFile(): string {
  const dir = mkdtempSync(join(tmpdir(), "miniature-train-persistence-"));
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

test("a fresh store loads saved data from the file on startup", () => {
  const file = tempDataFile();

  const first = createStore(file);
  const created = first.create(validTrain);
  first.create({ ...validTrain, name: "Hill Line", from: "Brighton", to: "London" });
  assert.strictEqual(first.list().length, 2);

  // A brand-new store on the same file simulates a restart.
  const second = createStore(file);
  const loaded = second.list();
  assert.strictEqual(loaded.length, 2);
  assert.deepStrictEqual(loaded[0], created);
  assert.strictEqual(second.get(created.id)?.name, "Coastal Express");
  assert.deepStrictEqual(new Set(second.stations()), new Set(["Portsmouth", "Brighton", "London"]));
});

test("create() writes the train to the data file", () => {
  const file = tempDataFile();
  const store = createStore(file);
  const created = store.create(validTrain);

  assert.ok(existsSync(file), "data file should exist after a mutation");
  const saved = JSON.parse(readFileSync(file, "utf8")) as unknown[];
  assert.strictEqual(saved.length, 1);
  assert.deepStrictEqual(saved[0], created);
  // No leftover temp file from the atomic write.
  assert.ok(!existsSync(`${file}.tmp`));
});

test("a store with no file present starts empty and does not fail", () => {
  const file = tempDataFile(); // directory exists, file does not
  const store = createStore(file);
  assert.deepStrictEqual(store.list(), []);
});

test("a store with a corrupt data file starts empty instead of crashing", () => {
  const file = tempDataFile();
  writeFileSync(file, "{not json", "utf8");
  const store = createStore(file);
  assert.deepStrictEqual(store.list(), []);

  // And it recovers: the next mutation overwrites the corrupt file.
  store.create(validTrain);
  const reloaded = createStore(file);
  assert.strictEqual(reloaded.list().length, 1);
});

test("a store without a file path stays in-memory and writes nothing", () => {
  const store = createStore();
  store.create(validTrain);
  assert.strictEqual(store.list().length, 1);
  assert.ok(!existsSync(join(process.cwd(), "data.json")));
});

test("the default data file is data.json next to src/", () => {
  assert.ok(DEFAULT_DATA_FILE.endsWith(`${join("src", "data.json")}`) || DEFAULT_DATA_FILE.endsWith("/src/data.json"));
});
