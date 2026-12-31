import { test } from "node:test";
import assert from "node:assert";
import { greet } from "../src/index.ts";

test('greet("world") returns "Hello, world!"', () => {
  assert.strictEqual(greet("world"), "Hello, world!");
});

test('greet("Ada") returns "Hello, Ada!"', () => {
  assert.strictEqual(greet("Ada"), "Hello, Ada!");
});
