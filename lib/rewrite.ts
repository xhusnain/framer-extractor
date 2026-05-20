import fs from "fs";
import path from "path";
import type { LogFn } from "./crawl";

const URL_RE = /https?:\/\/[^\s"'<>)\\]+/g;
const TEXT_EXTS = new Set([".html", ".htm", ".css", ".js", ".mjs", ".json", ".svg", ".xml"]);

function* walk(dir: string): Generator<string> {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(full);
    else yield full;
  }
}

function basenameOfUrl(u: string): string | null {
  try {
    const url = new URL(u.replace(/&amp;/g, "&"));
    return path.basename(url.pathname) || null;
  } catch { return null; }
}

export interface RewriteOptions {
  outDir: string;
  onLog: LogFn;
}

export async function rewrite(opts: RewriteOptions): Promise<{ filesRewritten: number }> {
  const { outDir, onLog } = opts;
  const assetsDir = path.join(outDir, "assets");
  const byBasename = new Map<string, string>();
  for (const name of fs.readdirSync(assetsDir)) {
    byBasename.set(name, path.join("assets", name));
  }

  function relPathFrom(fromFileRel: string, toRel: string): string {
    const fromDir = path.dirname(path.join(outDir, fromFileRel));
    const toAbs = path.join(outDir, toRel);
    let r = path.relative(fromDir, toAbs);
    if (!r.startsWith(".") && !r.startsWith("/")) r = "./" + r;
    return r;
  }

  let touched = 0;
  for (const abs of walk(outDir)) {
    const rel = path.relative(outDir, abs);
    const ext = path.extname(abs).toLowerCase();
    if (!TEXT_EXTS.has(ext)) continue;
    const before = fs.readFileSync(abs, "utf8");
    const inAssets = rel.startsWith("assets" + path.sep);

    const seen = new Set<string>();
    const replacements: [string, string][] = [];
    for (const m of before.matchAll(URL_RE)) {
      const url = m[0];
      if (seen.has(url)) continue;
      seen.add(url);
      const bn = basenameOfUrl(url);
      if (!bn || !byBasename.has(bn)) continue;
      const localRel = byBasename.get(bn)!;
      const replacement = inAssets
        ? "./" + bn
        : relPathFrom(rel, localRel);
      replacements.push([url, replacement]);
    }
    replacements.sort((a, b) => b[0].length - a[0].length);
    let after = before;
    for (const [url, rep] of replacements) after = after.split(url).join(rep);
    if (after !== before) {
      fs.writeFileSync(abs, after);
      touched++;
    }
  }
  onLog("rewrite", `Rewrote URLs in ${touched} files`);
  return { filesRewritten: touched };
}
