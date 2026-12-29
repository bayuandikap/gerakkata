import { NextResponse } from "next/server";
import { apiError } from "../../../lib/api/errors";
import { PROJECT_INCLUDE, serializeProject } from "../../../lib/api/serialize";
import { prisma } from "../../../lib/db";
import { getLLMProvider } from "../../../lib/llm";
import { formatLLMErrorForUser } from "../../../lib/llm/errors";
import { enrichStoryboardImages } from "../../../lib/images/resolve";
import { CreateProjectSchema, createProjectFromStoryboard } from "../../../lib/storyboard/project";
import { generateStoryboard } from "../../../lib/storyboard/service";

export const runtime = "nodejs";

export async function GET(request: Request) {
  try {
    const query = new URL(request.url).searchParams.get("q")?.trim().slice(0, 100) ?? "";
    const projects = await prisma.project.findMany({
      where: query
        ? {
            OR: [
              { title: { contains: query } },
              { inputText: { contains: query } },
            ],
          }
        : undefined,
      orderBy: { createdAt: "desc" },
      take: query ? 50 : 30,
      include: PROJECT_INCLUDE,
    });
    return NextResponse.json({ projects: projects.map(serializeProject) });
  } catch (error) {
    return apiError(error, 500);
  }
}

export async function POST(request: Request) {
  try {
    const body = CreateProjectSchema.parse(await request.json());
    const { storyboard, attempts, durationWarning } = await generateStoryboard(
      {
        inputText: body.inputText,
        durationSec: body.durationSec,
        aspectRatio: body.aspectRatio,
        style: body.style,
        language: body.language,
        tone: body.tone,
      },
      { provider: getLLMProvider(), maxAttempts: 3 },
    );
    const storyboardWithImages = await enrichStoryboardImages(storyboard);
    const created = await createProjectFromStoryboard(body, storyboardWithImages);
    const full = await prisma.project.findUniqueOrThrow({
      where: { id: created.id },
      include: PROJECT_INCLUDE,
    });
    return NextResponse.json(
      { project: serializeProject(full), attempts, durationWarning },
      { status: 201 },
    );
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
