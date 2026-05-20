import { NextRequest } from "next/server";
import fs from "fs";
import path from "path";
import { getJob } from "@/lib/jobs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_req: NextRequest, ctx: { params: Promise<{ jobId: string }> }) {
  const { jobId } = await ctx.params;
  const job = getJob(jobId);
  if (!job) return new Response("job not found", { status: 404 });
  if (job.status !== "done" || !job.result) {
    return new Response("job not finished", { status: 409 });
  }
  const zipPath = job.result.zipPath;
  if (!fs.existsSync(zipPath)) return new Response("zip missing", { status: 404 });

  const stat = fs.statSync(zipPath);
  const filename = path.basename(zipPath);
  const fileStream = fs.createReadStream(zipPath);
  const webStream = new ReadableStream({
    start(controller) {
      fileStream.on("data", (chunk) => controller.enqueue(chunk));
      fileStream.on("end", () => controller.close());
      fileStream.on("error", (e) => controller.error(e));
    },
    cancel() { fileStream.destroy(); },
  });
  return new Response(webStream, {
    headers: {
      "Content-Type": "application/zip",
      "Content-Length": String(stat.size),
      "Content-Disposition": `attachment; filename="${filename}"`,
    },
  });
}
