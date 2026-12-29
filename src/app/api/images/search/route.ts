import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError } from "../../../../lib/api/errors";
import { resolveSceneImage } from "../../../../lib/images/resolve";

export const runtime = "nodejs";

const ImageSearchBodySchema = z
  .object({
    query: z.string().trim().min(2, "Kata kunci gambar terlalu pendek").max(100),
  })
  .strict();

/** Find and download one free topic image for a scene query. */
export async function POST(request: Request) {
  try {
    const body = ImageSearchBodySchema.parse(await request.json());
    const image = await resolveSceneImage(body.query);
    if (!image.fileName) {
      return NextResponse.json(
        { error: "Gambar yang cocok tidak ditemukan atau layanan gambar sedang sibuk. Coba kata kunci lain." },
        { status: 404 },
      );
    }
    return NextResponse.json({ image });
  } catch (error) {
    return apiError(error, 400);
  }
}
