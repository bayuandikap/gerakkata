import { NextResponse } from "next/server";
import { apiError } from "../../../../lib/api/errors";
import { PROJECT_INCLUDE, serializeProject } from "../../../../lib/api/serialize";
import { prisma } from "../../../../lib/db";
import { enrichScenesWithImages } from "../../../../lib/images/resolve";
import { importStoryboardTransfer, parseStoryboardTransfer } from "../../../../lib/storyboard/transfer";

export const runtime = "nodejs";

/** Create a fresh draft project from an exported storyboard JSON payload. */
export async function POST(request: Request) {
  try {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Berkas bukan JSON yang valid." }, { status: 400 });
    }
    const transfer = parseStoryboardTransfer(body);
    const scenesWithImages = await enrichScenesWithImages(transfer.scenes, transfer.title, {
      concurrency: 2,
      searchTimeoutMs: 4_000,
      downloadTimeoutMs: 6_000,
    });
    const created = await importStoryboardTransfer({ ...transfer, scenes: scenesWithImages });
    const full = await prisma.project.findUniqueOrThrow({
      where: { id: created.id },
      include: PROJECT_INCLUDE,
    });
    return NextResponse.json({ project: serializeProject(full) }, { status: 201 });
  } catch (error) {
    return apiError(error, 400);
  }
}
