import { NextResponse } from "next/server";
import fs from "node:fs";
import path from "node:path";
import { getFilesBucket } from "../../../../../lib/d1";
import { db } from "../../../../../lib/db";
import { renderJobs } from "../../../../../lib/db/schema";
import { eq } from "drizzle-orm";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const job = await db.query.renderJobs.findFirst({ where: eq(renderJobs.id, id) });
  if (!job || job.status !== "done" || !job.outputPath) {
    return NextResponse.json({ error: "Video belum tersedia." }, { status: 404 });
  }

  const outputPath = job.outputPath;
  if (outputPath.startsWith("r2:")) {
    const key = outputPath.slice(3);
    const bucket = getFilesBucket();
    if (!bucket) return NextResponse.json({ error: "Storage tidak tersedia." }, { status: 500 });
    const obj = await bucket.get(key);
    if (!obj) return NextResponse.json({ error: "File tidak ditemukan." }, { status: 404 });
    const body = await obj.arrayBuffer();
    return new Response(body, {
      headers: {
        "Content-Type": "video/mp4",
        "Content-Disposition": `attachment; filename="${id}.mp4"`,
        "Cache-Control": "public, max-age=31536000, immutable",
      },
    });
  }

  // Local fallback (dev).
  const rendersDir = path.join(process.cwd(), "storage", "renders");
  const filePath = path.resolve(rendersDir, path.basename(outputPath));
  if (!fs.existsSync(filePath)) {
    return NextResponse.json({ error: "File tidak ditemukan." }, { status: 404 });
  }
  const stat = fs.statSync(filePath);
  const stream = fs.createReadStream(filePath);
  return new Response(stream as any, {
    headers: {
      "Content-Type": "video/mp4",
      "Content-Length": String(stat.size),
      "Content-Disposition": `attachment; filename="${path.basename(filePath)}"`,
    },
  });
}
