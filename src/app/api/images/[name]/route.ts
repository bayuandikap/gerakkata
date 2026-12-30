import { NextResponse } from "next/server";
import { imageContentType, readImage } from "../../../../lib/images/storage";

export const runtime = "nodejs";

type Context = { params: Promise<{ name: string }> };

/** Serve a stored scene image by its safe hash file name. */
export async function GET(_request: Request, context: Context) {
  const { name } = await context.params;
  const bytes = await readImage(name);
  if (!bytes) {
    return NextResponse.json({ error: "Gambar tidak ditemukan." }, { status: 404 });
  }
  return new NextResponse(new Uint8Array(bytes), {
    status: 200,
    headers: {
      "Content-Type": imageContentType(name),
      "Content-Length": String(bytes.length),
      "Cache-Control": "public, max-age=31536000, immutable",
    },
  });
}
