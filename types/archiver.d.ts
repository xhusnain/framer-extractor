// Minimal types for archiver v8+ (ESM, named exports).
// @types/archiver is still v7-era and doesn't reflect the new API.

declare module "archiver" {
  import type { Stream } from "stream";

  interface ZipOptions {
    zlib?: { level?: number };
    store?: boolean;
    comment?: string;
  }

  export class ZipArchive extends Stream {
    constructor(opts?: ZipOptions);
    pointer(): number;
    pipe<T extends NodeJS.WritableStream>(dest: T): T;
    directory(dirpath: string, destpath?: string | false): this;
    file(filepath: string, data?: { name?: string }): this;
    append(source: string | Buffer | NodeJS.ReadableStream, data?: { name: string }): this;
    finalize(): Promise<void>;
    on(event: "warning" | "error", listener: (err: NodeJS.ErrnoException) => void): this;
    on(event: string, listener: (...args: unknown[]) => void): this;
  }

  export class Archiver extends ZipArchive {}
}
