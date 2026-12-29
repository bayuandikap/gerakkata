import { NextResponse } from "next/server";
import { apiError } from "../../../lib/api/errors";
import { buildScenePreviewHtml } from "../../../lib/templates/preview";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Render a live, escaped scene preview for the storyboard editor. */
export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      templateId?: unknown;
      onScreenText?: unknown;
      visualParams?: unknown;
      aspectRatio?: unknown;
      imageSrc?: unknown;
    };
    const html = buildScenePreviewHtml({
      templateId: body.templateId,
      onScreenText: body.onScreenText,
      visualParams: body.visualParams,
      aspectRatio: body.aspectRatio,
      imageSrc: body.imageSrc,
    });
    return new NextResponse(html, {
      headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
    });
  } catch (error) {
    return apiError(error, 400);
  }
}
