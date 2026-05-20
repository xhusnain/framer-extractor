"use client";

import { useEffect, useRef, useState } from "react";

type Status = "idle" | "running" | "done" | "error";

interface JobResult {
  zipPath: string;
  zipBytes: number;
  pagesCrawled: number;
  assetsTotal: number;
}

export default function Home() {
  const [url, setUrl] = useState("");
  const [maxPages, setMaxPages] = useState(100);
  const [stripJs, setStripJs] = useState(true);
  const [fetchMissing, setFetchMissing] = useState(true);

  const [status, setStatus] = useState<Status>("idle");
  const [jobId, setJobId] = useState<string | null>(null);
  const [logs, setLogs] = useState<string[]>([]);
  const [result, setResult] = useState<JobResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const logEndRef = useRef<HTMLDivElement | null>(null);
  const esRef = useRef<EventSource | null>(null);

  useEffect(() => {
    logEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [logs]);

  useEffect(() => {
    return () => { esRef.current?.close(); };
  }, []);

  async function startExtraction(e: React.FormEvent) {
    e.preventDefault();
    if (status === "running") return;
    setStatus("running");
    setLogs([]);
    setResult(null);
    setError(null);
    setJobId(null);

    try {
      const res = await fetch("/api/extract", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          url,
          maxPages,
          fetchMissingAssets: fetchMissing,
          stripRuntimeJs: stripJs,
        }),
      });
      if (res.status === 409) {
        const j = await res.json();
        setError(`Busy — already running job ${j.runningJobId}. Reattaching…`);
        setJobId(j.runningJobId);
        attachStream(j.runningJobId);
        return;
      }
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error || `HTTP ${res.status}`);
      }
      const { jobId: newId } = await res.json();
      setJobId(newId);
      attachStream(newId);
    } catch (err) {
      setStatus("error");
      setError((err as Error).message);
    }
  }

  function attachStream(id: string) {
    esRef.current?.close();
    const es = new EventSource(`/api/stream/${id}`);
    esRef.current = es;

    es.addEventListener("snapshot", (ev) => {
      const data = JSON.parse((ev as MessageEvent).data);
      setLogs(data.logs || []);
      setStatus(data.status);
      if (data.result) setResult(data.result);
      if (data.error) setError(data.error);
    });
    es.addEventListener("log", (ev) => {
      const newLines: string[] = JSON.parse((ev as MessageEvent).data);
      setLogs((prev) => [...prev, ...newLines]);
    });
    es.addEventListener("end", (ev) => {
      const data = JSON.parse((ev as MessageEvent).data);
      setStatus(data.status);
      if (data.result) setResult(data.result);
      if (data.error) setError(data.error);
      es.close();
    });
    es.onerror = () => {
      // Transient errors ignored; server ends the stream on completion.
    };
  }

  const isRunning = status === "running";

  return (
    <main className="min-h-screen bg-zinc-950 text-zinc-100">
      <div className="max-w-3xl mx-auto px-6 py-10 space-y-8">
        <header>
          <h1 className="text-3xl font-semibold tracking-tight">Framer Extractor</h1>
          <p className="text-zinc-400 mt-2">
            Crawl any published Framer (or JS-rendered) site, capture every asset, rewrite URLs, and download a static ZIP.
          </p>
        </header>

        <form onSubmit={startExtraction} className="space-y-4 bg-zinc-900/50 border border-zinc-800 rounded-xl p-5">
          <div>
            <label className="block text-sm text-zinc-400 mb-1.5">Site URL</label>
            <input
              type="url"
              required
              placeholder="https://something.framer.website/"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              disabled={isRunning}
              className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2.5 text-base focus:outline-none focus:border-zinc-600 disabled:opacity-50"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-sm text-zinc-400 mb-1.5">Max pages</label>
              <input
                type="number"
                min={1}
                max={1000}
                value={maxPages}
                onChange={(e) => setMaxPages(Number(e.target.value))}
                disabled={isRunning}
                className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2.5 focus:outline-none focus:border-zinc-600 disabled:opacity-50"
              />
            </div>
            <label className="flex items-center gap-2 text-sm select-none mt-6">
              <input
                type="checkbox"
                checked={fetchMissing}
                onChange={(e) => setFetchMissing(e.target.checked)}
                disabled={isRunning}
                className="accent-emerald-500"
              />
              Fetch missing assets
            </label>
            <label className="flex items-center gap-2 text-sm select-none mt-6">
              <input
                type="checkbox"
                checked={stripJs}
                onChange={(e) => setStripJs(e.target.checked)}
                disabled={isRunning}
                className="accent-emerald-500"
              />
              Static snapshot (strip JS)
            </label>
          </div>

          <div className="flex items-center gap-3">
            <button
              type="submit"
              disabled={isRunning || !url}
              className="px-4 py-2.5 bg-emerald-500 hover:bg-emerald-400 disabled:bg-zinc-700 disabled:text-zinc-400 text-zinc-950 font-medium rounded-lg transition"
            >
              {isRunning ? "Extracting…" : "Extract"}
            </button>
            {jobId && (
              <span className="text-xs text-zinc-500 font-mono">job {jobId}</span>
            )}
          </div>
        </form>

        {(logs.length > 0 || error) && (
          <section className="bg-zinc-900/50 border border-zinc-800 rounded-xl overflow-hidden">
            <div className="px-4 py-2.5 border-b border-zinc-800 flex items-center justify-between">
              <span className="text-sm text-zinc-400">Live log</span>
              <StatusPill status={status} />
            </div>
            <div className="p-4 font-mono text-xs leading-relaxed text-zinc-300 max-h-96 overflow-y-auto">
              {logs.map((line, i) => {
                const [stage, ...rest] = line.split("\t");
                return (
                  <div key={i} className="whitespace-pre-wrap">
                    <span className="text-zinc-500">[{stage}]</span> {rest.join("\t")}
                  </div>
                );
              })}
              {error && (
                <div className="text-red-400 mt-2">! {error}</div>
              )}
              <div ref={logEndRef} />
            </div>
          </section>
        )}

        {status === "done" && result && jobId && (
          <section className="bg-emerald-500/5 border border-emerald-500/30 rounded-xl p-5 flex items-center justify-between">
            <div>
              <p className="text-emerald-300 font-medium">Extraction complete</p>
              <p className="text-sm text-zinc-400 mt-1">
                {result.pagesCrawled} pages · {result.assetsTotal} assets · {(result.zipBytes / 1024 / 1024).toFixed(1)} MB
              </p>
            </div>
            <a
              href={`/api/download/${jobId}`}
              className="px-4 py-2.5 bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-medium rounded-lg transition"
            >
              Download ZIP
            </a>
          </section>
        )}

        <footer className="text-xs text-zinc-600 pt-4 border-t border-zinc-900">
          Local tool · jobs auto-delete after 1 hour · static snapshots open with any static host.
        </footer>
      </div>
    </main>
  );
}

function StatusPill({ status }: { status: Status }) {
  const map: Record<Status, [string, string]> = {
    idle: ["bg-zinc-800 text-zinc-400", "idle"],
    running: ["bg-amber-500/15 text-amber-300", "running"],
    done: ["bg-emerald-500/15 text-emerald-300", "done"],
    error: ["bg-red-500/15 text-red-300", "error"],
  };
  const [cls, label] = map[status];
  return <span className={`px-2 py-0.5 text-xs rounded-full ${cls}`}>{label}</span>;
}
