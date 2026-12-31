// Minimal ambient declarations for the Node built-ins used here, so the
// project type-checks without adding @types/node (no new dependencies).
// Script-style (no top-level import/export) so the declare-module blocks
// are ambient and the declare-var globals take effect. tsx strips types
// at runtime, so this file has no runtime effect.
declare module "node:http" {
  export const createServer: any;
  export type Server = any;
  export type IncomingMessage = any;
  export type ServerResponse = any;
  export type RequestListener = any;
}

declare module "node:crypto" {
  export function randomUUID(): string;
}

declare var process: {
  env: Record<string, string | undefined>;
  argv: string[];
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
