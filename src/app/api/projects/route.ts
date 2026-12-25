import { NextResponse } from "next/server";
import { apiError } from "../../../lib/api/errors";
import { PROJECT_INCLUDE, serializeProject } from "../../../lib/api/serialize";
import { prisma } from "../../../lib/db";
import { getLLMProvider } from "../../../lib/llm";
import { CreateProjectSchema, createProjectFromStoryboard } from "../../../lib/storyboard/project";
import { generateStoryboard } from "../../../lib/storyboard/service";

export const runtime = "nodejs";

export async function GET() {
  try {
    const projects = await prisma.project.findMany({
      orderBy: { createdAt: "desc" },
      take: 30,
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
    const { storyboard, attempts } = await generateStoryboard(
      {
        inputText: body.inputText,
        durationSec: body.durationSec,
        aspectRatio: body.aspectRatio,
        style: body.style,
        language: body.language,
      },
      { provider: getLLMProvider(), maxAttempts: 3 },
    );
    const created = await createProjectFromStoryboard(body, storyboard);
    const full = await prisma.project.findUniqueOrThrow({
      where: { id: created.id },
      include: PROJECT_INCLUDE,
    });
    return NextResponse.json({ project: serializeProject(full), attempts }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message.includes("GEMINI_API_KEY") || message.includes("Gemini API error")) {
      return NextResponse.json({ error: message }, { status: 502 });
    }
    return apiError(error, 400);
  }
}
