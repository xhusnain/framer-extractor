# Framer Extractor — Export Any Framer Site to Static HTML

> A free, open-source web app that downloads a published Framer website, captures every asset, rewrites all URLs, and packages everything into a portable ZIP of static HTML you can host anywhere.

**Keywords:** framer export, framer to html, export framer site, download framer website, framer site cloner, framer to static html, react to static html, headless browser site export, framer site downloader, framer scraper, save framer page offline, static site export tool, framer.website export, next.js extractor, playwright site crawler.

---

## What it does

Framer publishes sites as JavaScript-rendered single-page apps. That makes them hard to:

- host outside Framer (Netlify, Vercel, GitHub Pages, your own server)
- archive offline for clients
- inspect, learn from, or migrate to a custom stack
- audit for SEO without paying for full Framer plans

**Framer Extractor** runs a headless Chromium browser server-side, fully renders every page of the target site, intercepts every network request, downloads every asset, and rewrites all the URLs so the site works as plain HTML/CSS/JS from a static host. No login, no subscription, no paywall.

Works on:

- `*.framer.website` and `*.framer.ai` URLs
- Custom-domain Framer sites
- Any other JavaScript-rendered site (Next.js, React, Vue, Astro client-side-only, etc.)

## Features

- **Multi-page crawl** — discovers and follows every internal link until it has the whole site
- **Asset capture** — images, fonts, SVGs, CSS, JS modules, JSON, video, audio
- **Two-phase download** — captures what the browser loads, then grabs the references it never touched (unused font weights, hover-state images, search-index JSON, code-split modules)
- **URL rewriting** — converts every absolute and relative reference to local relative paths so the export works offline and from any folder
- **Static-snapshot mode** — optionally strips the runtime JavaScript so the page renders identically with no JS dependencies (handy if the original runtime is broken or unwelcome)
- **Live progress** — Server-Sent Events stream the crawl/download/rewrite log in real time
- **One-click ZIP download** — finished extraction is packaged as `<hostname>.zip`
- **Local-first** — runs entirely on your machine; no third-party services, no upload to anyone else's server
- **Reusable library** — the extraction pipeline lives in standalone `lib/*.ts` modules you can import from a CLI, a cron job, or your own app

## Screenshots

> _Add screenshots here when you publish the repo:_
> - `docs/screenshots/01-home.png` — the URL input form
> - `docs/screenshots/02-progress.png` — live log streaming during a crawl
> - `docs/screenshots/03-done.png` — the download button after completion

## Quick start

### Requirements

- macOS, Linux, or Windows (WSL)
- Node.js 20 or newer
- Roughly 200 MB of free disk for the Playwright Chromium download (one-time)

### Install

```bash
git clone https://github.com/<your-username>/framer-extractor.git
cd framer-extractor
npm install
npx playwright install chromium
```

### Run

```bash
npm run dev
```

Open **http://localhost:3000** in your browser.

1. Paste any Framer URL.
2. Pick how many pages to crawl (default 100), whether to fetch missing assets, and whether to strip the runtime JS.
3. Click **Extract**.
4. Watch the live log.
5. Click **Download ZIP** when it's done.

Unzip the result and open `site/index.html` from any static web server — or upload to Netlify, Vercel, GitHub Pages, Cloudflare Pages, S3, or your own host.

## How it works

The pipeline is five small, composable steps:

| Step | What it does | Module |
|---|---|---|
| 1. **Crawl** | Launches headless Chromium, follows internal links, captures every network response, scrolls each page to trigger lazy-loaded assets, bakes resolved URLs into the DOM, saves the final rendered HTML | `lib/crawl.ts` |
| 2. **Fetch missing** | Re-scans every saved HTML/CSS/JS file for absolute URLs the browser never requested (e.g., font variants, code-split chunks, search-index JSON) and HTTP-downloads them directly | `lib/fetch-missing.ts` |
| 3. **Rewrite** | Replaces every external URL in every HTML/CSS/JS/SVG file with the correct relative path to the local asset. Handles `&amp;` HTML-entity encoding, query strings, and matches by basename so renamed files work | `lib/rewrite.ts` |
| 4. **Strip JS** _(optional)_ | Removes `<script>` tags and `preload`/`modulepreload` hints, then normalizes any leftover `opacity:0`/`translateY()` styles so the static snapshot renders identically without the original runtime | `lib/strip-js.ts` |
| 5. **Zip** | Streams the result into a temp file, then atomic-renames into place so partial ZIPs are never served | `lib/zip.ts` |

The web UI in `app/` is just a thin wrapper around `lib/extractor.ts`, which orchestrates the five steps and emits a stage/message log line for every interesting event. The same library can be imported by a CLI or a serverless worker.

## API

If you'd rather skip the UI:

```bash
# Start a job
curl -X POST http://localhost:3000/api/extract \
  -H "content-type: application/json" \
  -d '{"url":"https://flowsuite.framer.website/","maxPages":100,"stripRuntimeJs":true,"fetchMissingAssets":true}'
# → {"jobId":"abc123…"}

# Stream live logs (Server-Sent Events)
curl -N http://localhost:3000/api/stream/<jobId>

# Or poll for status
curl http://localhost:3000/api/status/<jobId>

# Download the ZIP when status = "done"
curl -O -J http://localhost:3000/api/download/<jobId>
```

## Programmatic use

Import the orchestrator directly from any Node script:

```ts
import { extract } from "./framer-extractor/lib/extractor";

const result = await extract({
  startUrl: "https://flowsuite.framer.website/",
  jobDir: "/tmp/my-export",
  maxPages: 100,
  fetchMissingAssets: true,
  stripRuntimeJs: true,
  onLog: (stage, msg) => console.log(`[${stage}] ${msg}`),
});

console.log(result.zipPath);  // → /tmp/my-export/flowsuite.framer.website.zip
```

## Use cases

- **Free Framer hosting alternative** — export your design and host it on a free static host instead of paying for Framer's hosting plans
- **Client deliverables** — hand a client the complete source of a Framer site as static HTML/CSS so they aren't locked into a Framer subscription
- **Archival** — preserve a Framer site exactly as it looked on a specific date, including all dependencies
- **Offline viewing** — browse a marketing site on a flight without internet
- **Inspiration & learning** — study how a polished Framer site is built, copy patterns into your own work
- **Migration prep** — get a clean static baseline before porting to Next.js, Astro, SvelteKit, or any other framework
- **Audits** — run Lighthouse, axe, Pa11y, or SEO crawlers against the snapshot without rate-limiting the live site

## FAQ

### Does it work on `*.framer.website` and `*.framer.ai` URLs?

Yes. Both work identically.

### Does it work on Framer sites with custom domains?

Yes. The crawler treats the start URL's origin as the boundary — any same-origin link gets followed.

### Can it export Framer Sites with auth gates or paywalls?

No. The crawler runs as an anonymous public visitor. It captures whatever a visitor without a login session would see.

### What about CMS-driven pages?

If the CMS pages are linked from anywhere on the site, the crawler will discover and capture them. Pages reachable only by typing a URL won't be captured unless you provide them.

### What's left behind?

- **Outbound social links** (Twitter/X, LinkedIn, GitHub, etc.) remain as absolute URLs — that's intentional.
- **Analytics endpoints** (Google Analytics, Framer Events) are blocklisted so your local snapshot doesn't phone home.
- **A handful of font/image variants that 404 on Framer's own CDN** — they're broken on the original site too.

### Will the animations and interactions still work?

Two modes:

- **Strip JS on** (default) — produces a fully static snapshot. Scroll animations, mobile menu toggles, and dynamic widgets stop. Content stays visible.
- **Strip JS off** — keeps the original runtime. Animations and interactions may work, but Framer's runtime can occasionally fail when offline. Use this if your snapshot looks broken.

### Is this legal?

You're responsible for what you crawl. Public Framer sites generally have no robots.txt blocking access, but copying someone else's design and republishing it is the same as any other copyright concern. Fair use for personal archival, client handoffs of your own work, and learning is generally fine. Republishing someone else's site as your own is not.

### Does it work on non-Framer sites?

Yes — anything that renders client-side in a headless Chromium will work: Next.js, React, Vue, SvelteKit (client-only), Astro client-islands, and so on.

## Comparison with alternatives

| Tool | JavaScript rendering | Multi-page crawl | URL rewriting | Free | Open source |
|---|---|---|---|---|---|
| `wget --mirror` | No | Yes | Partial | Yes | Yes |
| HTTrack | No | Yes | Yes | Yes | Yes |
| SingleFile (browser extension) | Yes | No | Yes | Yes | Yes |
| Paid "framer export" SaaS | Yes | Yes | Yes | No (subscription) | No |
| **Framer Extractor (this project)** | **Yes** | **Yes** | **Yes** | **Yes** | **Yes** |

## Limitations

- Long-running. A medium-sized Framer site (30–50 pages) takes 5–15 minutes.
- Local-only by default. Deployment to Vercel won't work because Playwright doesn't fit in a 10-second serverless function. Render/Railway/Fly with a Dockerfile would.
- One job at a time. A second submission gets a 409 with the running job id (the UI auto-reattaches).
- In-memory job registry. Restarting `npm run dev` forgets in-progress jobs (the ZIPs on disk are still there).

## Roadmap

- [ ] CLI wrapper (`npx framer-extractor https://…`)
- [ ] Sitemap-based seed list for sites where some pages aren't linked
- [ ] Optional inlining of CSS for single-file output
- [ ] Optional inlining of `srcset` to a single chosen resolution
- [ ] Dockerfile for self-hosted deployments
- [ ] GitHub Action that auto-mirrors a Framer site on push

PRs welcome.

## Project structure

```
framer-extractor/
├── app/
│   ├── page.tsx                       # UI: URL form + SSE log + download
│   └── api/
│       ├── extract/route.ts           # POST → start job
│       ├── stream/[jobId]/route.ts    # SSE → live logs
│       ├── status/[jobId]/route.ts    # GET  → JSON job snapshot
│       └── download/[jobId]/route.ts  # GET  → ZIP file
├── lib/
│   ├── jobs.ts                        # in-memory job registry + cleanup
│   ├── extractor.ts                   # pipeline orchestrator
│   ├── crawl.ts                       # Playwright crawl + asset capture
│   ├── fetch-missing.ts               # second-pass downloader
│   ├── rewrite.ts                     # URL rewriting
│   ├── strip-js.ts                    # static-snapshot mode
│   └── zip.ts                         # streaming ZIP
├── types/archiver.d.ts                # ambient module for archiver v8
├── docs/specs/                        # design docs
└── jobs/                              # per-job workdirs (gitignored)
```

## Tech stack

- **Next.js 16** (App Router) for the UI and API routes
- **TypeScript** throughout
- **Tailwind CSS** for styling
- **Playwright** (headless Chromium) for the crawl
- **archiver** for streaming ZIP creation
- **Server-Sent Events** for live progress
- **No database, no queue, no external services**

## Contributing

1. Fork and clone.
2. `npm install && npx playwright install chromium`.
3. `npm run dev`.
4. Make changes, run `npx tsc --noEmit` to verify types.
5. Open a PR.

Bug reports with the live URL that failed and the error from the live log are especially welcome.

## License

MIT. See `LICENSE`.

## Topics

`framer` `framer-export` `framer-to-html` `framer-downloader` `framer-scraper` `framer-cloner` `static-site-export` `headless-chromium` `playwright` `nextjs` `web-scraper` `site-archiver` `react-to-html` `static-html` `site-export` `offline-website` `website-mirror` `crawler` `typescript`
