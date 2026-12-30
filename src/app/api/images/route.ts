import { NextResponse } from "next/server";
import {
  ImageUploadError,
  MAX_IMAGE_UPLOAD_BYTES,
  saveUploadedImage,
} from "../../../lib/media/images";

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
    if (file.size > MAX_IMAGE_UPLOAD_BYTES) {
      return NextResponse.json({ error: "Ukuran gambar maksimal 5 MB." }, { status: 400 });
    }
    if (file.type && !file.type.startsWith("image/")) {
      return NextResponse.json({ error: "Berkas harus berupa gambar." }, { status: 400 });
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const filename = await saveUploadedImage(buffer);
    return NextResponse.json({ filename, url: `/api/images/${filename}` });
  } catch (error) {
    if (error instanceof ImageUploadError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    return NextResponse.json({ error: "Unggah gambar gagal." }, { status: 400 });
  }
}
