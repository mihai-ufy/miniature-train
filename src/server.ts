import { createServer as createHttpServer } from "node:http";
import type { IncomingMessage, Server, ServerResponse } from "node:http";
import { createStore, type TrainStore } from "./store.ts";

function sendJson(
  res: ServerResponse,
  status: number,
  body: unknown,
  extraHeaders: Record<string, string> = {},
): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, { "content-type": "application/json", ...extraHeaders });
  res.end(payload);
}

/**
 * Parse a `limit`/`offset` query value. Absent means "not supplied"
 * (valid, no value); present values must be non-negative integers
 * (digits only, so "-1", "1.5", "abc" and "" are all invalid).
 */
function parsePaginationParam(
  raw: string | null,
): { valid: boolean; value: number | undefined } {
  if (raw === null) return { valid: true, value: undefined };
  if (!/^\d+$/.test(raw)) return { valid: false, value: undefined };
  const value = Number(raw);
  if (!Number.isSafeInteger(value)) return { valid: false, value: undefined };
  return { valid: true, value };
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

      if (method === "GET" && segments.length === 1 && segments[0] === "meta") {
        sendJson(res, 200, {
          service: "miniature-train",
          version: "1.0.0",
        });
        return;
      }

      if (method === "GET" && segments.length === 1 && segments[0] === "health") {
        sendJson(res, 200, {
          status: "ok",
          ok: true,
          count: store.list().length,
          uptime: process.uptime(),
        });
        return;
      }

      if (method === "GET" && segments.length === 1 && segments[0] === "stats") {
        const allTrains = store.list();
        sendJson(res, 200, {
          service: "miniature-train",
          version: "1.0.0",
          uptime: process.uptime(),
          total: allTrains.length,
          archived: allTrains.filter((train) => train.archived === true).length,
          distinct: new Set(allTrains.map((train) => train.from)).size,
        });
        return;
      }

      if (segments[0] === "trains" && segments.length === 1) {
        if (method === "GET") {
          const limit = parsePaginationParam(url.searchParams.get("limit"));
          const offset = parsePaginationParam(url.searchParams.get("offset"));
          if (!limit.valid || !offset.valid) {
            sendJson(res, 400, {
              error: "Query parameters limit and offset must be non-negative integers",
            });
            return;
          }
          const archivedRaw = url.searchParams.get("archived");
          let archived: boolean | undefined;
          if (archivedRaw !== null) {
            if (archivedRaw === "true") {
              archived = true;
            } else if (archivedRaw === "false") {
              archived = false;
            } else {
              sendJson(res, 400, {
                error: "Query parameter archived must be true or false",
              });
              return;
            }
          }
          const departsAfterRaw = url.searchParams.get("departsAfter");
          const departsBeforeRaw = url.searchParams.get("departsBefore");
          const departsAfter = departsAfterRaw === null ? undefined : Date.parse(departsAfterRaw);
          const departsBefore = departsBeforeRaw === null ? undefined : Date.parse(departsBeforeRaw);
          if (departsAfter !== undefined && Number.isNaN(departsAfter)) {
            sendJson(res, 400, {
              error: "Query parameter departsAfter must be a valid ISO 8601 date",
            });
            return;
          }
          if (departsBefore !== undefined && Number.isNaN(departsBefore)) {
            sendJson(res, 400, {
              error: "Query parameter departsBefore must be a valid ISO 8601 date",
            });
            return;
          }
          const departsOnRaw = url.searchParams.get("departsOn");
          let departsOn: string | undefined;
          if (departsOnRaw !== null) {
            // Strict YYYY-MM-DD: reject malformed values such as
            // "2026-1-1", "2026-13-01", "2026-02-30", or a datetime.
            const match = /^\d{4}-\d{2}-\d{2}$/.exec(departsOnRaw);
            const parsedDate = match === null ? undefined : new Date(`${departsOnRaw}T00:00:00Z`);
            if (
              parsedDate === undefined ||
              Number.isNaN(parsedDate.getTime()) ||
              parsedDate.toISOString().slice(0, 10) !== departsOnRaw
            ) {
              sendJson(res, 400, {
                error: "Query parameter departsOn must be a valid YYYY-MM-DD date",
              });
              return;
            }
            departsOn = departsOnRaw;
          }
          const sortRaw = url.searchParams.get("sort");
          let sort: "name" | "departsAt" | undefined;
          if (sortRaw !== null) {
            if (sortRaw === "name" || sortRaw === "departsAt") {
              sort = sortRaw;
            } else {
              sendJson(res, 400, {
                error: "Query parameter sort must be name or departsAt",
              });
              return;
            }
          }
          const from = url.searchParams.get("from");
          const to = url.searchParams.get("to");
          const search = url.searchParams.get("search");
          const searchTerm = search === null ? undefined : search.toLowerCase();
          const all = store
            .list()
            .filter(
              (train) =>
                (archived === undefined || train.archived === archived) &&
                (from === null || train.from === from) &&
                (to === null || train.to === to) &&
                (departsAfter === undefined || Date.parse(train.departsAt) > departsAfter) &&
                (departsBefore === undefined || Date.parse(train.departsAt) < departsBefore) &&
                (departsOn === undefined ||
                  new Date(Date.parse(train.departsAt)).toISOString().slice(0, 10) === departsOn) &&
                (searchTerm === undefined ||
                  train.name.toLowerCase().includes(searchTerm) ||
                  train.from.toLowerCase().includes(searchTerm) ||
                  train.to.toLowerCase().includes(searchTerm)),
            );
          // Sort the filtered list before pagination so X-Total-Count
          // still reports the filtered, pre-pagination count. Absent
          // sort keeps the existing insertion order. Array.prototype.sort
          // is stable, so equal keys keep their relative order.
          const sorted =
            sort === undefined
              ? all
              : [...all].sort((a, b) =>
                  sort === "name"
                    ? a.name < b.name
                      ? -1
                      : a.name > b.name
                        ? 1
                        : 0
                    : Date.parse(a.departsAt) - Date.parse(b.departsAt),
                );
          const start = offset.value ?? 0;
          const page =
            limit.value === undefined
              ? sorted.slice(start)
              : sorted.slice(start, start + limit.value);
          // Body shape is unchanged (a plain array); the pre-pagination
          // total travels in the X-Total-Count header.
          sendJson(res, 200, page, { "x-total-count": String(all.length) });
          return;
        }
        if (method === "POST") {
          const body = await readJsonBody(req);
          if (body === undefined || body === null || typeof body !== "object" || Array.isArray(body)) {
            sendJson(res, 400, { error: "Request body must be a JSON object" });
            return;
          }
          const { name, from, to, departsAt, archived } = body as Record<string, unknown>;
          if (!isNonEmptyString(name) || !isNonEmptyString(from) || !isNonEmptyString(to) || !isNonEmptyString(departsAt)) {
            sendJson(res, 400, {
              error: "Fields name, from, to, and departsAt are required and must be non-empty strings",
            });
            return;
          }
          if (name.length > 200 || from.length > 200 || to.length > 200 || departsAt.length > 200) {
            sendJson(res, 400, {
              error: "Fields name, from, to, and departsAt must be at most 200 characters",
            });
            return;
          }
          if (archived !== undefined && typeof archived !== "boolean") {
            sendJson(res, 400, {
              error: "Field archived must be a boolean when provided",
            });
            return;
          }
          const train = store.create({ name, from, to, departsAt, archived });
          sendJson(res, 201, train);
          return;
        }
        sendJson(res, 404, { error: "Not found" });
        return;
      }

      if (segments[0] === "trains" && segments.length === 2) {
        if (method === "GET") {
          const train = store.get(segments[1]);
          if (!train) {
            sendJson(res, 404, { error: "Train not found" });
            return;
          }
          sendJson(res, 200, train);
          return;
        }
        if (method === "PATCH") {
          const body = await readJsonBody(req);
          if (body === undefined || body === null || typeof body !== "object" || Array.isArray(body)) {
            sendJson(res, 400, { error: "Request body must be a JSON object" });
            return;
          }
          const archived = (body as Record<string, unknown>).archived;
          if (typeof archived !== "boolean") {
            sendJson(res, 400, { error: "Field archived must be a boolean" });
            return;
          }
          const updated = store.setArchived(segments[1], archived);
          if (!updated) {
            sendJson(res, 404, { error: "Train not found" });
            return;
          }
          sendJson(res, 200, updated);
          return;
        }
        if (method === "DELETE") {
          if (!store.delete(segments[1])) {
            sendJson(res, 404, { error: "Train not found" });
            return;
          }
          res.writeHead(204);
          res.end();
          return;
        }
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
