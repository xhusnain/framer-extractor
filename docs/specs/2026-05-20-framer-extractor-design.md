# Framer Extractor — Design

A local Next.js web app that takes a published Framer (or any JS-rendered) site URL, crawls it with headless Chromium, downloads every asset, rewrites all URLs to local paths, optionally strips the runtime JS, and returns a ZIP of the static site.

## Goals

- Single-page UI: paste URL → live progress → ZIP download.
- Reproduces the result of the working `extract.mjs` + `fetch-missing.mjs` + `rewrite.mjs` + `strip-js.mjs` pipeline behind one button.
- Local-only (no auth, no DB, no queue).
- Reusable: extraction logic in `lib/` modules with explicit `onLog(stage, msg)` callbacks; UI is the only consumer for now but a CLI wrapper would be a small addition.

## Non-goals

- Deployment to Vercel/serverless (Playwright doesn't fit in the 10s function limit).
- Multi-user concurrency (one job at a time; second request returns "busy").
- Persistent job history (job dirs cleaned up after >1h on next request).
- Authentication.

## Architecture

```
app/
  page.tsx                       form + SSE log + download button
  api/extract/route.ts           POST   → create jobId, kick off pipeline
  api/stream/[jobId]/route.ts    GET    → SSE log stream
  api/download/[jobId]/route.ts  GET    → ZIP file
lib/
  jobs.ts        in-memory Map<jobId, JobState>
  extractor.ts   orchestrator: crawl → fetch-missing → rewrite → strip-js → zip
  crawl.ts       Playwright crawl + asset capture (port of extract.mjs)
  fetch-missing.ts  second-pass downloader
  rewrite.ts     URL rewriting (basename match, &amp; safe)
  strip-js.ts    optional JS stripping
jobs/<jobId>/    per-job workdir (gitignored)
  site/          extracted files
  output.zip     final ZIP
```

## Job lifecycle

1. POST `/api/extract` with `{ url, maxPages, stripJs, fetchMissing }`.
2. Server: create `jobs/<jobId>/`, store `{ status: 'running', logs: [] }`, fire-and-forget the pipeline.
3. Pipeline writes to `logs` array via `onLog`.
4. Pipeline ends → `{ status: 'done' | 'error', zipPath }`.
5. GET `/api/stream/<jobId>` is an SSE endpoint that flushes any new log lines every ~200ms until `status !== 'running'`.
6. GET `/api/download/<jobId>` streams the ZIP with `Content-Disposition: attachment`.

## Concurrency

In-memory `runningJobs` count. If `≥ 1`, POST returns `409 Busy` with the running jobId. Browser refresh re-attaches to the existing log stream.

## Cleanup

On every API request: walk `jobs/` and delete dirs whose `mtime` > 1 hour ago.

## Failure handling

- Playwright launch fails → job ends with `status: 'error'`, last log line carries the message.
- Individual page failure → logged, job continues (matches current script behavior).
- ZIP step writes to a tmp file then renames, so partial ZIPs are never served.

## Reusability

Each `lib/*.ts` exports a single async function taking a config object including `onLog`. No globals, no top-level side effects. A future `bin/cli.ts` could import `extractor.ts` directly and run from the terminal.

## Out-of-scope (explicit YAGNI)

- Job queue
- Multiple concurrent extractions
- Persistent storage / database
- Auth or rate limiting
- Live preview of the extracted site in an iframe
