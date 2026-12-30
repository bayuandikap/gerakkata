import { NextResponse } from "next/server";
import fs from "node:fs";
import path from "node:path";
import { getFilesBucket } from "../../../../../lib/d1";
import { db } from "../../../../../lib/db";
import { renderJobs } from "../../../../../lib/db/schema";
import { eq } from "drizzle-orm";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Accept a rendered MP4 from the worker and store it (R2 or local). */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const job = await db.query.renderJobs.findFirst({ where: eq(renderJobs.id, id) });
  if (!job) return NextResponse.json({ error: "Job tidak ditemukan." }, { status: 404 });

  const form = await request.formData();
  const file = form.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "File video wajib diunggah." }, { status: 400 });
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  const key = `videos/${id}.mp4`;
  const bucket = getFilesBucket();

  if (bucket) {
    await bucket.put(key, buffer, { httpMetadata: { contentType: "video/mp4" } });
    await db.update(renderJobs).set({ outputPath: `r2:${key}` }).where(eq(renderJobs.id, id));
    return NextResponse.json({ key, r2: true });
  }

  // Local fallback for dev (no R2 binding).
  const rendersDir = path.join(process.cwd(), "storage", "renders");
  fs.mkdirSync(rendersDir, { recursive: true });
  fs.writeFileSync(path.join(rendersDir, `${id}.mp4`), buffer);
  await db.update(renderJobs).set({ outputPath: `${id}.mp4` }).where(eq(renderJobs.id, id));
  return NextResponse.json({ key: `${id}.mp4`, r2: false });
}
