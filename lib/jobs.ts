import fs from "fs";
import path from "path";
import { randomUUID } from "crypto";
import { extract } from "./extractor";

export type JobStatus = "running" | "done" | "error";

export interface JobState {
  id: string;
  status: JobStatus;
  startUrl: string;
  startedAt: number;
  endedAt?: number;
  logs: string[];          // each line: "<stage>\t<msg>"
  result?: {
    zipPath: string;
    zipBytes: number;
    pagesCrawled: number;
    assetsTotal: number;
  };
  error?: string;
}

const JOBS_ROOT = path.join(process.cwd(), "jobs");
fs.mkdirSync(JOBS_ROOT, { recursive: true });

// In-memory registry. Process restart wipes it (acceptable for a local tool).
const jobs = new Map<string, JobState>();
let runningCount = 0;

const ONE_HOUR_MS = 60 * 60 * 1000;

export function cleanupOldJobs() {
  const now = Date.now();
  for (const name of fs.readdirSync(JOBS_ROOT, { withFileTypes: true })) {
    if (!name.isDirectory()) continue;
    const dir = path.join(JOBS_ROOT, name.name);
    try {
      const st = fs.statSync(dir);
      if (now - st.mtimeMs > ONE_HOUR_MS) {
        fs.rmSync(dir, { recursive: true, force: true });
        jobs.delete(name.name);
      }
    } catch { /* ignore */ }
  }
}

export function getJob(id: string): JobState | undefined {
  return jobs.get(id);
}

export function isBusy(): { busy: boolean; jobId?: string } {
  if (runningCount === 0) return { busy: false };
  for (const j of jobs.values()) {
    if (j.status === "running") return { busy: true, jobId: j.id };
  }
  return { busy: false };
}

export interface StartJobOptions {
  startUrl: string;
  maxPages?: number;
  fetchMissingAssets?: boolean;
  stripRuntimeJs?: boolean;
}

export function startJob(opts: StartJobOptions): JobState {
  cleanupOldJobs();
  const id = randomUUID().slice(0, 12);
  const jobDir = path.join(JOBS_ROOT, id);
  fs.mkdirSync(jobDir, { recursive: true });

  const job: JobState = {
    id,
    status: "running",
    startUrl: opts.startUrl,
    startedAt: Date.now(),
    logs: [],
  };
  jobs.set(id, job);
  runningCount++;

  // Fire-and-forget pipeline
  (async () => {
    try {
      const result = await extract({
        startUrl: opts.startUrl,
        jobDir,
        maxPages: opts.maxPages,
        fetchMissingAssets: opts.fetchMissingAssets,
        stripRuntimeJs: opts.stripRuntimeJs,
        onLog: (stage, msg) => {
          job.logs.push(`${stage}\t${msg}`);
        },
      });
      job.result = result;
      job.status = "done";
    } catch (e) {
      job.error = (e as Error).message || String(e);
      job.logs.push(`error\t${job.error}`);
      job.status = "error";
    } finally {
      job.endedAt = Date.now();
      runningCount--;
    }
  })();

  return job;
}
