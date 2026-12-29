import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { NextResponse } from "next/server";
import { fetchRelatedImage, writeFallbackImage } from "../../../../lib/media/images";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Fetch a topic-correlated image and return its bytes for preview use. */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const query = (searchParams.get("q") ?? "").trim();
  if (!query) {
    return new NextResponse(null, { status: 404 });
  }

  const destPath = path.join(os.tmpdir(), `preview-img-${Date.now()}-${Math.random().toString(36).slice(2)}.jpg`);
  try {
    const ok = await fetchRelatedImage(query, destPath);
    if (!ok || !fs.existsSync(destPath)) {
      writeFallbackImage(destPath);
    }
    const buffer = fs.readFileSync(destPath);
    if (buffer.byteLength === 0) {
      return new NextResponse(null, { status: 404 });
    }
    return new NextResponse(buffer, {
      headers: {
        "Content-Type": "image/jpeg",
        "Cache-Control": "public, max-age=3600",
      },
    });
  } finally {
    fs.rmSync(destPath, { force: true });
  }
}
