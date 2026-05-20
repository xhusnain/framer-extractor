import { NextRequest, NextResponse } from "next/server";
import { getJob } from "@/lib/jobs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_req: NextRequest, ctx: { params: Promise<{ jobId: string }> }) {
  const { jobId } = await ctx.params;
  const job = getJob(jobId);
  if (!job) return NextResponse.json({ error: "not found" }, { status: 404 });
  return NextResponse.json({
    id: job.id,
    status: job.status,
    startUrl: job.startUrl,
    startedAt: job.startedAt,
    endedAt: job.endedAt,
    result: job.result,
    error: job.error,
    logTail: job.logs.slice(-20),
  });
}
