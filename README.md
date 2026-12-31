# miniature-train

miniature-train is a small TypeScript example project. Its entry point,
`src/index.ts`, exports a `greet(name)` function that returns
`` `Hello, <name>!` ``, and when run directly it prints `greet("world")`
—that is, `Hello, world!`.

## Layout

- `src/` — source code, including the `greet` implementation in `src/index.ts`.
- `test/` — tests, including `test/greet.test.ts`, which checks `greet`
  against `node:test` and `node:assert`.

## Install

This project uses [Bun](https://bun.sh) `1.4.5` as its package manager
(`packageManager: bun@1.4.5` in `package.json`):

```sh
bun install
```

## Run

```sh
bun run start
```

This runs the `start` script from `package.json`, which executes:

```sh
node src/index.ts
```

It prints `Hello, world!`.

## Test

```sh
bun run test
```

This runs the `test` script from `package.json`, which executes:

```sh
tsx --test test/greet.test.ts
```

## API examples

Running `bun run start` (see [Run](#run)) also serves a small JSON
Train Timetable API on `http://127.0.0.1:3000` (set `PORT` to use a
different port). All responses are JSON.

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/health` | `{"status": "ok", "ok": true, "count": <stored trains>, "uptime": <seconds since start>}` |
| `POST` | `/trains` | Create a train from `name`, `from`, `to`, and `departsAt` (all non-empty strings); returns `201` with the created train, including its generated `id`. |
| `GET` | `/trains` | List trains. Optional exact-match filters `?from=<station>` and `?to=<station>` (combined with AND) and non-negative integer `limit`/`offset` pagination; the pre-pagination total is returned in the `X-Total-Count` header. |
| `GET` | `/trains/:id` | Return one train, or `404` if the id is unknown. |
| `GET` | `/stations` | Distinct `from`/`to` station names, in first-seen order. |

Create a train, then list only departures from Portsmouth:

```sh
curl -s -X POST http://127.0.0.1:3000/trains \
  -H 'content-type: application/json' \
  -d '{"name": "Coastal Express", "from": "Portsmouth", "to": "Brighton", "departsAt": "2026-01-01T09:00:00Z"}'
```

```json
{"id": "6c518441-a39c-4c2e-a54a-7585ae5ba701", "name": "Coastal Express", "from": "Portsmouth", "to": "Brighton", "departsAt": "2026-01-01T09:00:00Z"}
```

```sh
curl -s -i 'http://127.0.0.1:3000/trains?from=Portsmouth'
```

```json
[{"id": "6c518441-a39c-4c2e-a54a-7585ae5ba701", "name": "Coastal Express", "from": "Portsmouth", "to": "Brighton", "departsAt": "2026-01-01T09:00:00Z"}]
```

The list response carries `X-Total-Count: 1`. A non-integer or negative
`limit`/`offset` (for example `?limit=-1`) returns `400`, and a
`POST` with a missing, empty, or non-string field returns `400` with
an `{"error": ...}` body.

## Persistence and shutdown

Trains created through the API are persisted to `src/data.json`
(git-ignored runtime state, not source). The file is rewritten on every
mutation and reloaded on startup, so trains survive a restart — check
`GET /health` (`count`) or `GET /trains` after relaunching to confirm.
A missing or corrupt file simply starts the store empty; delete
`src/data.json` to reset to an empty timetable.

`PORT` sets the listen port (default `3000`). On `SIGTERM`/`SIGINT` the
server flushes the store, stops accepting new connections, and exits
promptly (a second signal, or a drain that exceeds 5 seconds, forces an
immediate exit) — so stopping it with `Ctrl-C` or `kill` loses no trains.
