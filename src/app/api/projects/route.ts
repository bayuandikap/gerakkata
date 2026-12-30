import { NextResponse } from "next/server";
import { apiError } from "../../../lib/api/errors";
import { serializeProject } from "../../../lib/api/serialize";
import { db } from "../../../lib/db";
import { projects, scenes, renderJobs } from "../../../lib/db/schema";
import { getLLMProvider } from "../../../lib/llm";
import { formatLLMErrorForUser } from "../../../lib/llm/errors";
import { CreateProjectSchema, createProjectFromStoryboard } from "../../../lib/storyboard/project";
import { generateStoryboard } from "../../../lib/storyboard/service";
import { eq, desc, asc, or, like } from "drizzle-orm";

export const runtime = "nodejs";

async function loadProjectWithIncludes(id: string) {
  const project = await db.query.projects.findFirst({ where: eq(projects.id, id) });
  if (!project) return null;
  const projectScenes = await db.query.scenes.findMany({
    where: eq(scenes.projectId, id),
    orderBy: asc(scenes.order),
  });
  const projectJobs = await db.query.renderJobs.findMany({
    where: eq(renderJobs.projectId, id),
    orderBy: desc(renderJobs.createdAt),
    limit: 5,
  });
  return { ...project, scenes: projectScenes, renderJobs: projectJobs };
}

export async function GET(request: Request) {
  try {
    const query = new URL(request.url).searchParams.get("q")?.trim().slice(0, 100) ?? "";
    let projectList;
    if (query) {
      projectList = await db.query.projects.findMany({
        where: or(like(projects.title, `%${query}%`), like(projects.inputText, `%${query}%`)),
        orderBy: desc(projects.createdAt),
        limit: 50,
      });
    } else {
      projectList = await db.query.projects.findMany({
        orderBy: desc(projects.createdAt),
        limit: 30,
      });
    }

    const fullProjects = await Promise.all(
      projectList.map(async (p: any) => {
        const s = await db.query.scenes.findMany({ where: eq(scenes.projectId, p.id), orderBy: asc(scenes.order) });
        const j = await db.query.renderJobs.findMany({ where: eq(renderJobs.projectId, p.id), orderBy: desc(renderJobs.createdAt), limit: 5 });
        return { ...p, scenes: s, renderJobs: j };
      }),
    );

    return NextResponse.json({ projects: fullProjects.map(serializeProject) });
  } catch (error) {
    return apiError(error, 500);
  }
}

export async function POST(request: Request) {
  try {
    const body = CreateProjectSchema.parse(await request.json());
    const { storyboard, attempts } = await generateStoryboard(
      {
        inputText: body.inputText,
        durationSec: body.durationSec,
        aspectRatio: body.aspectRatio,
        style: body.style,
        language: body.language,
        tone: body.tone,
      },
      { provider: getLLMProvider(), maxAttempts: 7 },
    );
    const created = await createProjectFromStoryboard(body, storyboard);
    const full = await loadProjectWithIncludes(created.id);
    if (!full) throw new Error("Proyek tidak ditemukan.");
    return NextResponse.json({ project: serializeProject(full as any), attempts }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message.includes("GEMINI_API_KEY")) {
      return NextResponse.json({ error: formatLLMErrorForUser(error) }, { status: 503 });
    }
    if (message.includes("Gemini API error") || message.includes("Gemini blocked")) {
      return NextResponse.json({ error: formatLLMErrorForUser(error) }, { status: 502 });
    }
    return apiError(error, 400);
  }
}
