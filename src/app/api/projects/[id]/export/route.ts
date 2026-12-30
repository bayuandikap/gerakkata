import { NextResponse } from "next/server";
import { apiError } from "../../../../../lib/api/errors";
import { db } from "../../../../../lib/db";
import { projects, scenes } from "../../../../../lib/db/schema";
import { eq, asc } from "drizzle-orm";
import { buildStoryboardTransfer, exportFilename } from "../../../../../lib/storyboard/transfer";

export const runtime = "nodejs";

type Context = { params: Promise<{ id: string }> };

/** Download the saved storyboard as a validated JSON file. */
export async function GET(_request: Request, context: Context) {
  try {
    const { id } = await context.params;
    const project = await db.query.projects.findFirst({ where: eq(projects.id, id) });
    if (project) {
      const projectScenes = await db.query.scenes.findMany({ where: eq(scenes.projectId, id), orderBy: asc(scenes.order) });
      (project as any).scenes = projectScenes;
    }
    if (!project) return NextResponse.json({ error: "Proyek tidak ditemukan." }, { status: 404 });
    const transfer = buildStoryboardTransfer(project);
    return new NextResponse(JSON.stringify(transfer, null, 2), {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="${exportFilename(project.title)}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    return apiError(error, 500);
  }
}
