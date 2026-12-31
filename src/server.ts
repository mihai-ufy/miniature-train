import { createServer as createHttpServer } from "node:http";
import type { IncomingMessage, Server, ServerResponse } from "node:http";
import { createStore, type TrainStore } from "./store.ts";

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, { "content-type": "application/json" });
  res.end(payload);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

async function readJsonBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Array<{ toString(encoding?: string): string }> = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as string));
  }
  const text = Buffer.concat(chunks as never).toString("utf8").trim();
  if (text === "") return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined; // sentinel for malformed JSON
  }
}

export function createHandler(store: TrainStore = createStore()) {
  return async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
    try {
      const url = new URL(req.url ?? "/", "http://localhost");
      let pathname = url.pathname;
      if (pathname.length > 1 && pathname.endsWith("/")) {
        pathname = pathname.slice(0, -1);
      }
      const segments = pathname.split("/").filter(Boolean).map(decodeURIComponent);
      const method = req.method ?? "GET";

      if (method === "GET" && segments.length === 1 && segments[0] === "health") {
        sendJson(res, 200, { status: "ok", ok: true });
        return;
      }

      if (segments[0] === "trains" && segments.length === 1) {
        if (method === "GET") {
          sendJson(res, 200, store.list());
          return;
        }
        if (method === "POST") {
          const body = await readJsonBody(req);
          if (body === undefined || body === null || typeof body !== "object" || Array.isArray(body)) {
            sendJson(res, 400, { error: "Request body must be a JSON object" });
            return;
          }
          const { name, from, to, departsAt } = body as Record<string, unknown>;
          if (!isNonEmptyString(name) || !isNonEmptyString(from) || !isNonEmptyString(to) || !isNonEmptyString(departsAt)) {
            sendJson(res, 400, {
              error: "Fields name, from, to, and departsAt are required and must be non-empty strings",
            });
            return;
          }
          const train = store.create({ name, from, to, departsAt });
          sendJson(res, 201, train);
          return;
        }
        sendJson(res, 404, { error: "Not found" });
        return;
      }

      if (segments[0] === "trains" && segments.length === 2 && method === "GET") {
        const train = store.get(segments[1]);
        if (!train) {
          sendJson(res, 404, { error: "Train not found" });
          return;
        }
        sendJson(res, 200, train);
        return;
      }

      if (method === "GET" && segments.length === 1 && segments[0] === "stations") {
        sendJson(res, 200, store.stations());
        return;
      }

      sendJson(res, 404, { error: "Not found" });
    } catch {
      if (!res.headersSent) {
        sendJson(res, 500, { error: "Internal server error" });
      } else {
        res.end();
      }
    }
  };
}

export function createServer(store: TrainStore = createStore()): Server {
  return createHttpServer(createHandler(store));
}

export default createServer;
