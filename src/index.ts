declare const console: {
  log: (...data: unknown[]) => void;
};

import { createServer } from "./server.ts";
import { createStore, DEFAULT_DATA_FILE } from "./store.ts";

export function greet(name: string): string {
  return `Hello, ${name}!`;
}

function main(): void {
  const parsed = process.env.PORT ? Number(process.env.PORT) : NaN;
  const port = Number.isInteger(parsed) && parsed > 0 ? parsed : 3000;
  const server = createServer(createStore(DEFAULT_DATA_FILE));
  server.listen(port, () => {
    console.log(`Train Timetable API listening on port ${port}`);
  });
}

const entry = process.argv[1] ?? "";
const isMain =
  (import.meta as { main?: boolean }).main === true ||
  entry.endsWith("/index.ts") ||
  entry.endsWith("/index.js") ||
  entry === "index.ts" ||
  entry === "index.js";

if (isMain) {
  main();
}
