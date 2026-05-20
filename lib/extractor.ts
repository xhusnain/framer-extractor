import fs from "fs";
import path from "path";
import { crawl, type LogFn } from "./crawl";
import { fetchMissing } from "./fetch-missing";
import { rewrite } from "./rewrite";
import { stripJs } from "./strip-js";
import { makeZip } from "./zip";

export interface ExtractOptions {
  startUrl: string;
  jobDir: string;       // /jobs/<id>
  maxPages?: number;
  fetchMissingAssets?: boolean;
  stripRuntimeJs?: boolean;
  onLog: LogFn;
}

export interface ExtractResult {
  zipPath: string;
  zipBytes: number;
  pagesCrawled: number;
  assetsTotal: number;
}

export async function extract(opts: ExtractOptions): Promise<ExtractResult> {
  const { startUrl, jobDir, onLog } = opts;
  const fetchMissingAssets = opts.fetchMissingAssets ?? true;
  const stripRuntimeJs = opts.stripRuntimeJs ?? true;
  const maxPages = opts.maxPages ?? 100;

  const siteDir = path.join(jobDir, "site");
  fs.mkdirSync(path.join(siteDir, "assets"), { recursive: true });

  onLog("start", `Extracting ${startUrl}`);
  const crawlRes = await crawl({ startUrl, outDir: siteDir, maxPages, onLog });

  if (fetchMissingAssets) {
    onLog("fetch-missing", "Looking for assets the browser never requested…");
    await fetchMissing({ outDir: siteDir, onLog });
  }

  onLog("rewrite", "Rewriting URLs to local paths…");
  await rewrite({ outDir: siteDir, onLog });

  if (stripRuntimeJs) {
    onLog("strip-js", "Stripping runtime JS for static snapshot mode…");
    await stripJs({ outDir: siteDir, onLog });
  }

  const zipName = safeZipName(startUrl) + ".zip";
  const zipPath = path.join(jobDir, zipName);
  onLog("zip", `Packaging ${zipName}…`);
  const { bytes } = await makeZip({ siteDir, outZipPath: zipPath, onLog });

  const totalAssets = fs.readdirSync(path.join(siteDir, "assets")).length;
  onLog("done", `✓ Done. ${crawlRes.pagesCrawled} pages, ${totalAssets} assets, ${(bytes / 1024 / 1024).toFixed(1)} MB`);

  return {
    zipPath,
    zipBytes: bytes,
    pagesCrawled: crawlRes.pagesCrawled,
    assetsTotal: totalAssets,
  };
}

function safeZipName(url: string): string {
  try {
    const h = new URL(url).hostname.replace(/[^a-zA-Z0-9.-]/g, "_");
    return h || "site";
  } catch {
    return "site";
  }
}
