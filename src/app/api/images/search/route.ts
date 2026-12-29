import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError } from "../../../../lib/api/errors";
import { resolveSceneImageCandidates } from "../../../../lib/images/resolve";

export const runtime = "nodejs";

const ImageSearchBodySchema = z
  .object({
    query: z.string().trim().min(2, "Kata kunci gambar terlalu pendek").max(100),
  })
  .strict();

/**
 * Find and download free topic image candidates for a scene query. `image`
 * stays as the first candidate for older clients; `candidates` lets the editor
 * preview several options before attaching one.
 */
export async function POST(request: Request) {
  try {
    const body = ImageSearchBodySchema.parse(await request.json());
    const candidates = await resolveSceneImageCandidates(body.query);
    const image = candidates[0];
    if (!image?.fileName) {
      return NextResponse.json(
        { error: "Gambar yang cocok tidak ditemukan atau layanan gambar sedang sibuk. Coba kata kunci lain." },
        { status: 404 },
      );
    }
    return NextResponse.json({ image, candidates });
  } catch (error) {
    return apiError(error, 400);
  }
}
