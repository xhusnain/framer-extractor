import { NextRequest, NextResponse } from "next/server";
import { isBusy, startJob } from "@/lib/jobs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const url = String(body.url || "").trim();
  if (!url) return NextResponse.json({ error: "url required" }, { status: 400 });
  try { new URL(url); } catch {
    return NextResponse.json({ error: "invalid url" }, { status: 400 });
  }

  const busy = isBusy();
  if (busy.busy) {
    return NextResponse.json({ error: "busy", runningJobId: busy.jobId }, { status: 409 });
  }

  const job = startJob({
    startUrl: url,
    maxPages: Number(body.maxPages) || 100,
    fetchMissingAssets: body.fetchMissingAssets !== false,
    stripRuntimeJs: body.stripRuntimeJs !== false,
  });

  return NextResponse.json({ jobId: job.id });
}
