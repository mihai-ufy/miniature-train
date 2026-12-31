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
