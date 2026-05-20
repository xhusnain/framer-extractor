import fs from "fs";
import path from "path";
import type { LogFn } from "./crawl";

function* walk(dir: string): Generator<string> {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(full);
    else if (entry.name.endsWith(".html") || entry.name.endsWith(".htm")) yield full;
  }
}

export interface StripJsOptions {
  outDir: string;
  onLog: LogFn;
}

export async function stripJs(opts: StripJsOptions): Promise<{ filesTouched: number }> {
  const { outDir, onLog } = opts;
  let touched = 0;
  for (const abs of walk(outDir)) {
    const before = fs.readFileSync(abs, "utf8");
    let after = before;
    after = after.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "");
    after = after.replace(/<script\b[^>]*\/>/gi, "");
    after = after.replace(/<link\b[^>]*rel=["'](?:modulepreload|preload)["'][^>]*>/gi, (m) => {
      return /as=["']script["']|\.mjs["']|\.js["']/i.test(m) ? "" : m;
    });
    after = after.replace(/opacity:\s*0(?:\.0+)?\s*;/g, "opacity: 1;");
    after = after.replace(/transform:\s*translateY\([^)]*\)/g, "transform: none");
    if (after !== before) {
      fs.writeFileSync(abs, after);
      touched++;
    }
  }
  onLog("strip-js", `Stripped JS from ${touched} HTML files`);
  return { filesTouched: touched };
}
