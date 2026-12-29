import fs from "node:fs";
import { NextResponse } from "next/server";
import { imageContentType, resolveStoredImagePath } from "../../../../lib/images/storage";

export const runtime = "nodejs";

type Context = { params: Promise<{ name: string }> };

/** Serve a stored scene image by its safe hash file name. */
export async function GET(_request: Request, context: Context) {
  const { name } = await context.params;
  const filePath = resolveStoredImagePath(name);
  if (!filePath || !fs.existsSync(/* turbopackIgnore: true */ filePath)) {
    return NextResponse.json({ error: "Gambar tidak ditemukan." }, { status: 404 });
  }
  const bytes = fs.readFileSync(/* turbopackIgnore: true */ filePath);
  return new NextResponse(new Uint8Array(bytes), {
    status: 200,
    headers: {
      "Content-Type": imageContentType(name),
      "Content-Length": String(bytes.length),
      "Cache-Control": "public, max-age=31536000, immutable",
    },
  });
}
