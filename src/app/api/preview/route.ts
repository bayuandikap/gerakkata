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
      image?: unknown;
    };
    const html = buildScenePreviewHtml({
      templateId: body.templateId,
      onScreenText: body.onScreenText,
      visualParams: body.visualParams,
      aspectRatio: body.aspectRatio,
      image: body.image,
    });
    return new NextResponse(html, {
      headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
    });
  } catch (error) {
    return new NextResponse(
      `<!doctype html><html><body style="margin:0;display:flex;align-items:center;justify-content:center;height:100vh;font-family:sans-serif;color:#666;font-size:12px;">Pratinjau akan muncul setelah isian lengkap.</body></html>`,
      { status: 200, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } },
    );
  }
}
