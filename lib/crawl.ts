import { chromium, type BrowserContext, type Response } from "playwright";
import fs from "fs";
import path from "path";
import crypto from "crypto";

export type LogFn = (stage: string, msg: string) => void;

export interface CrawlOptions {
  startUrl: string;
  outDir: string; // absolute path, must exist (contains assets/)
  maxPages?: number;
  concurrency?: number;
  onLog: LogFn;
}

export interface CrawlResult {
  pagesCrawled: number;
  assetsCaptured: number;
  pageMap: Map<string, string>;     // normalized URL → local html path (relative to outDir)
  assetMap: Map<string, string>;    // original URL → "assets/<filename>"
}

const SKIP_EXTS_FOR_PAGES = new Set([
  ".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg", ".avif", ".ico",
  ".pdf", ".zip", ".mp4", ".webm", ".mp3", ".woff", ".woff2", ".ttf",
  ".otf", ".css", ".js", ".mjs", ".json", ".xml", ".txt",
]);

function extFromContentType(ct: string): string {
  if (!ct) return "";
  const m = ct.split(";")[0].trim().toLowerCase();
  const map: Record<string, string> = {
    "text/css": ".css",
    "application/javascript": ".js",
    "text/javascript": ".js",
    "application/json": ".json",
    "image/png": ".png", "image/jpeg": ".jpg", "image/gif": ".gif",
    "image/webp": ".webp", "image/svg+xml": ".svg", "image/avif": ".avif",
    "image/x-icon": ".ico",
    "font/woff": ".woff", "font/woff2": ".woff2",
    "font/ttf": ".ttf", "font/otf": ".otf",
    "application/font-woff": ".woff", "application/font-woff2": ".woff2",
    "video/mp4": ".mp4", "video/webm": ".webm", "audio/mpeg": ".mp3",
  };
  return map[m] || "";
}

export async function crawl(opts: CrawlOptions): Promise<CrawlResult> {
  const { startUrl, outDir, onLog } = opts;
  const maxPages = opts.maxPages ?? 150;
  const concurrency = opts.concurrency ?? 2;
  const origin = new URL(startUrl).origin;
  const assetsDir = path.join(outDir, "assets");
  fs.mkdirSync(assetsDir, { recursive: true });

  const assetMap = new Map<string, string>();
  const basenameClaim = new Map<string, string>();
  const pageMap = new Map<string, string>();
  const queue: string[] = [];
  const queued = new Set<string>();
  const visited = new Set<string>();

  function normalizeUrl(u: string): string | null {
    try {
      const url = new URL(u, startUrl);
      url.hash = "";
      let p = url.pathname;
      if (p.length > 1 && p.endsWith("/")) p = p.slice(0, -1);
      url.pathname = p;
      return url.origin + url.pathname + (url.search || "");
    } catch { return null; }
  }
  function isInternal(url: string): boolean {
    try { return new URL(url).origin === origin; } catch { return false; }
  }
  function looksLikeAsset(url: string): boolean {
    try {
      const ext = path.extname(new URL(url).pathname).toLowerCase();
      return SKIP_EXTS_FOR_PAGES.has(ext);
    } catch { return false; }
  }
  function urlToLocalHtmlPath(u: string): string {
    const url = new URL(u);
    let p = url.pathname;
    if (p === "" || p === "/") return "index.html";
    if (p.startsWith("/")) p = p.slice(1);
    if (p.endsWith("/")) p = p.slice(0, -1);
    if (url.search) {
      const q = url.search.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 40);
      p = p + "_" + q;
    }
    return p + "/index.html";
  }
  function localFilename(url: string, ct: string): string {
    const u = new URL(url);
    let base = (path.basename(u.pathname).split("?")[0] || "").replace(/[^a-zA-Z0-9._-]/g, "_");
    if (!base || base === "_") base = "file";
    if (!path.extname(base)) base += extFromContentType(ct);
    const claimed = basenameClaim.get(base);
    if (!claimed) { basenameClaim.set(base, url); return base; }
    if (claimed === url) return base;
    const h = crypto.createHash("md5").update(url).digest("hex").slice(0, 8);
    const ext = path.extname(base);
    const stem = base.slice(0, -ext.length) || base;
    const dis = `${stem}__${h}${ext}`;
    basenameClaim.set(dis, url);
    return dis;
  }
  function enqueue(u: string) {
    const n = normalizeUrl(u);
    if (!n || !isInternal(n) || looksLikeAsset(n) || queued.has(n)) return;
    queued.add(n);
    queue.push(n);
  }

  async function saveResponse(response: Response) {
    try {
      const req = response.request();
      const url = req.url();
      if (!url.startsWith("http")) return;
      if (req.resourceType() === "document") return;
      const status = response.status();
      if (status < 200 || status >= 400) return;
      if (assetMap.has(url)) return;
      const ct = response.headers()["content-type"] || "";
      const fname = localFilename(url, ct);
      const localRel = path.join("assets", fname);
      const abs = path.join(outDir, localRel);
      if (!fs.existsSync(abs)) {
        const body = await response.body().catch(() => null);
        if (!body) return;
        fs.writeFileSync(abs, body);
      }
      assetMap.set(url, localRel);
    } catch { /* ignore */ }
  }

  async function bakeAbsoluteUrls(page: import("playwright").Page) {
    await page.evaluate(() => {
      const setAttr = (el: Element, attr: string) => {
        const v = el.getAttribute(attr);
        if (!v) return;
        try { el.setAttribute(attr, new URL(v, document.baseURI).href); } catch {}
      };
      const tagAttrs: [string, string][] = [
        ["a", "href"], ["link", "href"], ["area", "href"], ["use", "href"],
        ["img", "src"], ["script", "src"], ["iframe", "src"],
        ["source", "src"], ["video", "src"], ["audio", "src"],
        ["video", "poster"], ["embed", "src"], ["object", "data"],
      ];
      for (const [tag, attr] of tagAttrs) {
        document.querySelectorAll(`${tag}[${attr}]`).forEach(el => setAttr(el, attr));
      }
      document.querySelectorAll("[srcset]").forEach(el => {
        const v = el.getAttribute("srcset");
        if (!v) return;
        const rewritten = v.split(",").map(part => {
          const t = part.trim();
          const sp = t.indexOf(" ");
          const u = sp === -1 ? t : t.slice(0, sp);
          const desc = sp === -1 ? "" : t.slice(sp);
          try { return new URL(u, document.baseURI).href + desc; } catch { return t; }
        }).join(", ");
        el.setAttribute("srcset", rewritten);
      });
      document.querySelectorAll("[style]").forEach(el => {
        const s = el.getAttribute("style");
        if (!s || !s.includes("url(")) return;
        const out = s.replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/g, (_m, q, u) => {
          try { return `url(${q}${new URL(u, document.baseURI).href}${q})`; } catch { return _m; }
        });
        el.setAttribute("style", out);
      });
    });
  }

  async function autoScroll(page: import("playwright").Page) {
    await page.evaluate(async () => {
      await new Promise<void>((resolve) => {
        let total = 0;
        const step = 500;
        const timer = setInterval(() => {
          window.scrollBy(0, step);
          total += step;
          if (total >= document.body.scrollHeight) {
            clearInterval(timer);
            window.scrollTo(0, 0);
            setTimeout(() => resolve(), 1200);
          }
        }, 150);
      });
    }).catch(() => {});
  }

  async function crawlPage(context: BrowserContext, pageUrl: string) {
    if (visited.has(pageUrl)) return;
    visited.add(pageUrl);
    const localHtmlRel = urlToLocalHtmlPath(pageUrl);
    pageMap.set(pageUrl, localHtmlRel);
    const localHtmlAbs = path.join(outDir, localHtmlRel);
    fs.mkdirSync(path.dirname(localHtmlAbs), { recursive: true });

    const page = await context.newPage();
    page.on("response", saveResponse);
    try {
      onLog("crawl", `[${visited.size}] ${pageUrl}`);
      await page.goto(pageUrl, { waitUntil: "networkidle", timeout: 90000 });
      await autoScroll(page);
      await page.waitForTimeout(1200);
      await page.waitForLoadState("networkidle").catch(() => {});
      const links = await page.evaluate(() =>
        Array.from(document.querySelectorAll("a[href]")).map(a => (a as HTMLAnchorElement).href)
      );
      links.forEach(enqueue);
      await bakeAbsoluteUrls(page);
      const html = await page.content();
      fs.writeFileSync(localHtmlAbs, html);
    } catch (e) {
      onLog("crawl", `  ! ${pageUrl} -> ${(e as Error).message}`);
    } finally {
      await page.close().catch(() => {});
    }
  }

  onLog("crawl", `Launching Chromium…`);
  const browser = await chromium.launch();
  const context = await browser.newContext({
    userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
    viewport: { width: 1440, height: 900 },
  });

  enqueue(startUrl);
  while (queue.length && visited.size < maxPages) {
    const batch: Promise<void>[] = [];
    while (batch.length < concurrency && queue.length && visited.size + batch.length < maxPages) {
      const url = queue.shift()!;
      if (!visited.has(url)) batch.push(crawlPage(context, url));
    }
    await Promise.all(batch);
  }
  await browser.close();

  // Rewrite embedded URLs in text assets
  const TEXT_REWRITE_EXTS = new Set([".css", ".js", ".mjs", ".json", ".map", ".svg"]);
  let rewrote = 0;
  for (const [, localRel] of assetMap.entries()) {
    const ext = path.extname(localRel).toLowerCase();
    if (!TEXT_REWRITE_EXTS.has(ext)) continue;
    const abs = path.join(outDir, localRel);
    try {
      const before = fs.readFileSync(abs, "utf8");
      let after = before;
      const entries = [...assetMap.entries()].sort((a, b) => b[0].length - a[0].length);
      for (const [orig, otherRel] of entries) {
        if (!after.includes(orig)) continue;
        after = after.split(orig).join("./" + path.basename(otherRel));
      }
      if (after !== before) { fs.writeFileSync(abs, after); rewrote++; }
    } catch { /* ignore */ }
  }
  onLog("crawl", `Crawled ${visited.size} pages, ${assetMap.size} assets, rewrote ${rewrote} text-asset files`);

  return {
    pagesCrawled: visited.size,
    assetsCaptured: assetMap.size,
    pageMap,
    assetMap,
  };
}
