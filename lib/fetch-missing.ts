import fs from "fs";
import path from "path";
import type { LogFn } from "./crawl";

const URL_RE = /https?:\/\/[^\s"'<>)\\]+/g;
const ASSET_EXT_RE = /\.(?:png|jpg|jpeg|gif|webp|svg|avif|ico|woff2?|ttf|otf|css|js|mjs|json|xml|map|mp4|webm|mp3|pdf)(?:$|[?#])/i;

const MIRROR_HOSTS = new Set([
  "framerusercontent.com",
  "framer.com",
  "www.framer.com",
  "app.framerstatic.com",
  "fonts.gstatic.com",
  "fonts.googleapis.com",
]);
const BLACKLIST_HOSTS = new Set([
  "events.framer.com",
  "www.google-analytics.com",
  "googletagmanager.com",
  "www.googletagmanager.com",
]);
const TEXT_EXTS = new Set([".html", ".htm", ".css", ".js", ".mjs", ".json", ".svg", ".xml"]);

function* walk(dir: string): Generator<string> {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(full);
    else yield full;
  }
}

function pickFilename(url: string): string {
  const u = new URL(url);
  let base = path.basename(u.pathname);
  if (!base || base === "/") {
    base = (u.host.replace(/[^a-zA-Z0-9.-]/g, "_") + "_" + (u.search || "index")).slice(0, 80);
  }
  base = base.split("?")[0].replace(/[^a-zA-Z0-9._-]/g, "_");
  return base;
}

export interface FetchMissingOptions {
  outDir: string;
  onLog: LogFn;
  maxPasses?: number;
}

export interface FetchMissingResult {
  downloaded: number;
  failed: number;
}

async function singlePass(outDir: string, onLog: LogFn): Promise<{ downloaded: number; failed: number; newCount: number }> {
  const assetsDir = path.join(outDir, "assets");
  fs.mkdirSync(assetsDir, { recursive: true });
  const localFiles = new Set(fs.readdirSync(assetsDir));

  const candidates = new Set<string>();
  for (const abs of walk(outDir)) {
    const ext = path.extname(abs).toLowerCase();
    if (!TEXT_EXTS.has(ext)) continue;
    const text = fs.readFileSync(abs, "utf8");
    for (const m of text.matchAll(URL_RE)) {
      const raw = m[0].replace(/&amp;/g, "&").replace(/[.,;]$/, "");
      let url: URL;
      try { url = new URL(raw); } catch { continue; }
      if (BLACKLIST_HOSTS.has(url.host)) continue;
      if (!MIRROR_HOSTS.has(url.host) && !ASSET_EXT_RE.test(url.pathname)) continue;
      candidates.add(url.href);
    }
  }

  let downloaded = 0, failed = 0, skipped = 0;
  const urls = [...candidates];
  let i = 0;
  const N = 8;
  await Promise.all(Array.from({ length: N }, async () => {
    while (i < urls.length) {
      const url = urls[i++];
      const name = pickFilename(url);
      if (!name || localFiles.has(name)) { skipped++; continue; }
      try {
        const res = await fetch(url, {
          headers: {
            "user-agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36",
            "accept": "*/*",
          },
        });
        if (!res.ok) { failed++; continue; }
        const buf = Buffer.from(await res.arrayBuffer());
        fs.writeFileSync(path.join(assetsDir, name), buf);
        localFiles.add(name);
        downloaded++;
      } catch { failed++; }
    }
  }));

  onLog("fetch-missing", `pass: downloaded ${downloaded}, skipped ${skipped}, failed ${failed}`);
  return { downloaded, failed, newCount: downloaded };
}

export async function fetchMissing(opts: FetchMissingOptions): Promise<FetchMissingResult> {
  const { outDir, onLog } = opts;
  const maxPasses = opts.maxPasses ?? 5;
  let totalDownloaded = 0, totalFailed = 0;
  for (let p = 1; p <= maxPasses; p++) {
    onLog("fetch-missing", `Pass ${p}/${maxPasses}…`);
    const { downloaded, failed, newCount } = await singlePass(outDir, onLog);
    totalDownloaded += downloaded;
    totalFailed += failed;
    if (newCount === 0) {
      onLog("fetch-missing", `Converged after ${p} pass(es)`);
      break;
    }
  }
  onLog("fetch-missing", `Total: downloaded ${totalDownloaded}, persistent failures ${totalFailed}`);
  return { downloaded: totalDownloaded, failed: totalFailed };
}
