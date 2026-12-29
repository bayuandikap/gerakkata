import fs from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import { fetchRelatedImage, getImageDir } from "../../../../lib/media/images";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Auto-download a scene-related image and return its stored filename. */
export async function POST(request: Request) {
  try {
    const body = (await request.json()) as { query?: unknown };
    const query = typeof body.query === "string" ? body.query.trim() : "";
    if (!query) {
      return NextResponse.json({ error: "Kueri gambar wajib diisi." }, { status: 400 });
    }

    const filename = `${Date.now()}-${Math.random().toString(36).slice(2)}.jpg`;
    const dir = getImageDir();
    const destPath = path.join(dir, filename);
    const ok = await fetchRelatedImage(query, destPath);
    if (!ok || !fs.existsSync(destPath)) {
      try { fs.rmSync(destPath, { force: true }); } catch {}
      return NextResponse.json({ error: "Gambar terkait tidak ditemukan. Coba buat gambar AI." }, { status: 502 });
    }

    return NextResponse.json({ filename, url: `/api/images/${filename}` });
  } catch {
    return NextResponse.json({ error: "Unduh gambar gagal." }, { status: 400 });
  }
}
