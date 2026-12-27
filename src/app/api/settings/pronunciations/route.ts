import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError } from "../../../../lib/api/errors";
import { prisma } from "../../../../lib/db";
import { PronunciationListSchema } from "../../../../lib/tts/normalize";
import { getPronunciations, savePronunciations } from "../../../../lib/tts/pronunciation-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PayloadSchema = z.object({ entries: PronunciationListSchema }).strict();

export async function GET() {
  try {
    const entries = await getPronunciations(prisma);
    return NextResponse.json({ entries });
  } catch (error) {
    return apiError(error, 500);
  }
}

export async function PUT(request: Request) {
  try {
    const body = PayloadSchema.parse(await request.json());
    const entries = await savePronunciations(prisma, body.entries);
    return NextResponse.json({ entries });
  } catch (error) {
    return apiError(error, 400);
  }
}
