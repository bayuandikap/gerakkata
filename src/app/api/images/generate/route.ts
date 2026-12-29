import fs from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import { generateSceneImage, getImageDir } from "../../../../lib/media/images";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Generate a scene-related image and return its stored filename. */
export async function POST(request: Request) {
  try {
    const body = (await request.json()) as { prompt?: unknown };
    const prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
    if (!prompt) {
      return NextResponse.json({ error: "Prompt gambar wajib diisi." }, { status: 400 });
    }

    const filename = `${Date.now()}-${Math.random().toString(36).slice(2)}.jpg`;
    const dir = getImageDir();
    const destPath = path.join(dir, filename);
    const ok = await generateSceneImage(prompt, destPath);
    if (!ok || !fs.existsSync(destPath)) {
      try { fs.rmSync(destPath, { force: true }); } catch {}
      return NextResponse.json({ error: "Buat gambar gagal. Coba lagi nanti." }, { status: 502 });
    }

    return NextResponse.json({ filename, url: `/api/images/${filename}` });
  } catch {
    return NextResponse.json({ error: "Buat gambar gagal." }, { status: 400 });
  }
}