import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError } from "../../../../lib/api/errors";
import { prisma } from "../../../../lib/db";
import { removeUnreferencedImageFiles } from "../../../../lib/images/storage";

export const runtime = "nodejs";

const DiscardImagesBodySchema = z
  .object({
    fileNames: z.array(z.string().max(80)).max(20),
  })
  .strict();

/** Remove preview candidate files that were not chosen and are not referenced by any scene. */
export async function POST(request: Request) {
  try {
    const body = DiscardImagesBodySchema.parse(await request.json());
    const removed = await removeUnreferencedImageFiles(body.fileNames, prisma);
    return NextResponse.json({ removed });
  } catch (error) {
    return apiError(error, 400);
  }
}
