import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { NextResponse } from "next/server";
import { db } from "../../../../../lib/db";
import { renderJobs } from "../../../../../lib/db/schema";
import { eq } from "drizzle-orm";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Stream a finished MP4 with HTTP Range support for HTML5 video preview. */
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const job = await db.query.renderJobs.findFirst({ where: eq(renderJobs.id, id) });
  if (!job || job.status !== "done" || !job.outputPath) {
    return NextResponse.json({ error: "Video belum siap." }, { status: 404 });
  }

  // Only serve files from the dedicated renders directory.
  const rendersDir = path.resolve(process.cwd(), "storage", "renders");
  const filePath = path.resolve(rendersDir, path.basename(job.outputPath));
  if (!filePath.startsWith(`${rendersDir}${path.sep}`) || !fs.existsSync(filePath)) {
    return NextResponse.json({ error: "Berkas video tidak ditemukan." }, { status: 404 });
  }

  const stat = fs.statSync(filePath);
  const total = stat.size;
  const range = request.headers.get("range");
  const baseHeaders: Record<string, string> = {
    "Content-Type": "video/mp4",
    "Accept-Ranges": "bytes",
    "Cache-Control": "private, max-age=3600",
  };

  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
    if (!match) {
      return new NextResponse(null, { status: 416, headers: { "Content-Range": `bytes */${total}` } });
    }
    const start = match[1] ? Number.parseInt(match[1], 10) : 0;
    const end = match[2] ? Math.min(Number.parseInt(match[2], 10), total - 1) : total - 1;
    if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= total) {
      return new NextResponse(null, { status: 416, headers: { "Content-Range": `bytes */${total}` } });
    }
    const stream = fs.createReadStream(filePath, { start, end });
    return new NextResponse(Readable.toWeb(stream) as ReadableStream, {
      status: 206,
      headers: {
        ...baseHeaders,
        "Content-Range": `bytes ${start}-${end}/${total}`,
        "Content-Length": String(end - start + 1),
      },
    });
  }

  const stream = fs.createReadStream(filePath);
  return new NextResponse(Readable.toWeb(stream) as ReadableStream, {
    status: 200,
    headers: { ...baseHeaders, "Content-Length": String(total) },
  });
}
