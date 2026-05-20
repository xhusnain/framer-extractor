import { NextRequest } from "next/server";
import { getJob } from "@/lib/jobs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_req: NextRequest, ctx: { params: Promise<{ jobId: string }> }) {
  const { jobId } = await ctx.params;
  const job = getJob(jobId);
  if (!job) return new Response("job not found", { status: 404 });

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      let cursor = 0;
      const send = (event: string, data: unknown) => {
        controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
      };

      // Initial snapshot
      send("snapshot", { status: job.status, logs: job.logs, result: job.result, error: job.error });
      cursor = job.logs.length;

      const interval = setInterval(() => {
        if (job.logs.length > cursor) {
          const newLines = job.logs.slice(cursor);
          cursor = job.logs.length;
          send("log", newLines);
        }
        if (job.status !== "running") {
          send("end", { status: job.status, result: job.result, error: job.error });
          clearInterval(interval);
          controller.close();
        }
      }, 250);
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      "Connection": "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
