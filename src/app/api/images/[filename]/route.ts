import fs from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import { deleteStoredImage, resolveImagePath } from "../../../../lib/media/images";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Serve an uploaded scene image. */
export async function GET(_request: Request, context: { params: Promise<{ filename: string }> }) {
  const { filename } = await context.params;
  const safeName = path.basename(filename);
  const filePath = resolveImagePath(safeName);
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    return new NextResponse(null, { status: 404 });
  }
  const buffer = fs.readFileSync(filePath);
  const ext = path.extname(safeName).toLowerCase();
  const contentType =
    ext === ".png"
      ? "image/png"
      : ext === ".webp"
        ? "image/webp"
        : ext === ".gif"
          ? "image/gif"
          : "image/jpeg";
  return new NextResponse(buffer, {
    headers: { "Content-Type": contentType, "Cache-Control": "public, max-age=3600" },
  });
}

/** Delete an uploaded scene image from disk. */
export async function DELETE(_request: Request, context: { params: Promise<{ filename: string }> }) {
  const { filename } = await context.params;
  const removed = deleteStoredImage(filename);
  if (!removed) {
    return NextResponse.json({ error: "Gambar tidak ditemukan." }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}
