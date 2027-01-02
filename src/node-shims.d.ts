// Minimal ambient declarations for the Node built-ins used here, so the
// project type-checks without adding @types/node (no new dependencies).
// Script-style (no top-level import/export) so the declare-module blocks
// are ambient and the declare-var globals take effect. tsx strips types
// at runtime, so this file has no runtime effect.
declare module "node:http" {
  export const createServer: any;
  export type Server = any;
  export type ServerLike = {
    close(callback?: (err?: Error) => void): void;
    closeIdleConnections?(): void;
    closeAllConnections?(): void;
  };
  export type IncomingMessage = any;
  export type ServerResponse = any;
  export type RequestListener = any;
}

declare module "node:crypto" {
  export function randomUUID(): string;
}

declare var process: {
  uptime(): number;
  env: Record<string, string | undefined>;
  argv: string[];
  on(event: string, listener: (...args: unknown[]) => void): void;
  once(event: string, listener: (...args: unknown[]) => void): void;
  off(event: string, listener: (...args: unknown[]) => void): void;
  exit(code?: number): never;
};

declare var Buffer: {
  new (value: unknown): BufferLike;
  from(value: unknown): BufferLike;
  concat(chunks: BufferLike[]): BufferLike;
  isBuffer(value: unknown): value is BufferLike;
};

interface BufferLike {
  toString(encoding?: string): string;
}

declare var URL: {
  new (href: string, base?: string): {
    readonly pathname: string;
    readonly searchParams: { get(name: string): string | null };
  };
};

declare module "node:fs" {
  export function readFileSync(path: unknown, encoding: string): string;
  export function writeFileSync(path: unknown, data: string, encoding: string): void;
  export function renameSync(oldPath: unknown, newPath: unknown): void;
  export function existsSync(path: unknown): boolean;
  export function mkdtempSync(prefix: string): string;
  export function rmSync(path: unknown, options: { recursive?: boolean; force?: boolean }): void;
}

declare module "node:path" {
  export function dirname(path: string): string;
  export function join(...parts: string[]): string;
}

declare module "node:url" {
  export function fileURLToPath(url: unknown): string;
}


type TimerHandle = { unref?: () => void };
declare function setTimeout(callback: () => void, ms?: number): TimerHandle;
declare function clearTimeout(handle: TimerHandle): void;
