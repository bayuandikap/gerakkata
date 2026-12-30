import { NextResponse } from "next/server";
import { generateSceneImage } from "../../../../lib/media/images";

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

    const filename = await generateSceneImage(prompt);
    if (!filename) {
      return NextResponse.json({ error: "Buat gambar gagal. Coba lagi nanti." }, { status: 502 });
    }

    return NextResponse.json({ filename, url: `/api/images/${filename}` });
  } catch {
    return NextResponse.json({ error: "Buat gambar gagal." }, { status: 400 });
  }
}