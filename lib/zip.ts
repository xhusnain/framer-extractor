import fs from "fs";
import path from "path";
// archiver v8+ exports named classes (ESM). The bundled @types/archiver is
// stale; use a runtime-safe import and rely on a minimal local type.
import { ZipArchive } from "archiver";
import type { LogFn } from "./crawl";

export interface ZipOptions {
  siteDir: string;
  outZipPath: string;
  onLog: LogFn;
}

export function makeZip(opts: ZipOptions): Promise<{ bytes: number }> {
  const { siteDir, outZipPath, onLog } = opts;
  const tmpPath = outZipPath + ".tmp";

  return new Promise((resolve, reject) => {
    const output = fs.createWriteStream(tmpPath);
    const archive = new ZipArchive({ zlib: { level: 6 } });
    output.on("close", () => {
      fs.renameSync(tmpPath, outZipPath);
      onLog("zip", `Wrote ZIP: ${archive.pointer()} bytes`);
      resolve({ bytes: archive.pointer() });
    });
    archive.on("warning", (err: NodeJS.ErrnoException) => {
      if (err.code === "ENOENT") onLog("zip", `warning: ${err.message}`);
      else reject(err);
    });
    archive.on("error", reject);
    archive.pipe(output);
    archive.directory(siteDir, path.basename(siteDir));
    archive.finalize();
  });
}
