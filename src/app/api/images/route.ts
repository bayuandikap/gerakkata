import fs from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import { getImageDir } from "../../../lib/media/images";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Upload a scene image and return its stored filename. */
export async function POST(request: Request) {
  try {
    const form = await request.formData();
    const file = form.get("file");
    if (!(file instanceof File)) {
      return NextResponse.json({ error: "File gambar wajib diunggah." }, { status: 400 });
    }
    if (!file.type.startsWith("image/")) {
      return NextResponse.json({ error: "Berkas harus berupa gambar." }, { status: 400 });
    }
    if (file.size > 5 * 1024 * 1024) {
      return NextResponse.json({ error: "Ukuran gambar maksimal 5 MB." }, { status: 400 });
    }

    const ext = path.extname(file.name) || ".jpg";
    const filename = `${Date.now()}-${Math.random().toString(36).slice(2)}${ext}`;
    const dir = getImageDir();
    const buffer = Buffer.from(await file.arrayBuffer());
    fs.writeFileSync(path.join(dir, filename), buffer);

    return NextResponse.json({ filename, url: `/api/images/${filename}` });
  } catch (error) {
    return NextResponse.json({ error: "Unggah gambar gagal." }, { status: 400 });
  }
}
